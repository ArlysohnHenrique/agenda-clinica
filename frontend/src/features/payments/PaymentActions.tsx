import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, CreditCard, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { EntryFormModal } from '@/features/finance/EntryFormModal';
import { Badge } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { formatMoney, METHOD_LABEL } from '@/lib/format';
import { queryKeys } from '@/lib/queries';
import { showSendResult } from '@/features/whatsapp/sendResult';
import type { Appointment, PaymentLink } from '@/types';

type PaymentState = 'PAID' | 'UNPAID' | 'PACKAGE_PAID' | 'PACKAGE_DUE' | 'MONTHLY' | null;
type PaymentInfo = Pick<Appointment, 'priceCents' | 'status' | 'financialEntries'> & Partial<Pick<Appointment, 'package' | 'patient'>>;

/**
 * Pago (tem recebimento lançado), sessão de pacote (pago ou não), sessão de mensalidade (entra na cobrança do mês),
 * A receber (tem valor e ainda não foi pago) ou nada (sem valor / cancelado).
 */
export function paymentState(appointment: PaymentInfo): PaymentState {
  if (appointment.financialEntries?.length) return 'PAID';
  if (appointment.status === 'CANCELED') return null;
  if (appointment.package) return appointment.package.paidAt ? 'PACKAGE_PAID' : 'PACKAGE_DUE';
  if (!appointment.priceCents) return null;
  if (appointment.patient?.billingMode === 'MONTHLY') return 'MONTHLY';
  return 'UNPAID';
}

const BADGE: Record<Exclude<PaymentState, null>, { label: string; className: string }> = {
  PAID: { label: 'Pago', className: 'bg-emerald-100 text-emerald-700' },
  PACKAGE_PAID: { label: 'Pacote pago', className: 'bg-emerald-100 text-emerald-700' },
  PACKAGE_DUE: { label: 'Pacote a pagar', className: 'bg-amber-100 text-amber-800' },
  MONTHLY: { label: 'Mensalidade', className: 'bg-sky-100 text-sky-800' },
  UNPAID: { label: 'A receber', className: 'bg-amber-100 text-amber-800' },
};

export function PaymentBadge({ appointment }: { appointment: PaymentInfo }) {
  const state = paymentState(appointment);
  if (!state) return null;
  return <Badge className={BADGE[state].className}>{BADGE[state].label}</Badge>;
}

/**
 * Gera o link de pagamento e o sistema manda ao paciente pelo WhatsApp do sistema.
 * Se não sair (paciente não autorizou, WhatsApp desconectado...), mostra o motivo e oferece copiar o link.
 */
export async function sendPaymentLink(appointment: Appointment): Promise<PaymentLink> {
  const link = await api.post<PaymentLink>(`/appointments/${appointment.id}/payment-link`, { sendWhatsApp: true });
  showSendResult(link.whatsapp, {
    success: 'Cobrança enviada pelo WhatsApp',
    description: `${appointment.patient.name.split(' ')[0]} recebeu o link para pagar por PIX ou cartão.`,
    failure: 'A cobrança não foi enviada',
    copy: { label: 'Copiar link', text: link.url },
  });
  return link;
}

/** Dentro do agendamento: situação do pagamento e o botão de cobrar pelo WhatsApp. */
export function PaymentActions({ appointment }: { appointment: Appointment }) {
  const queryClient = useQueryClient();
  const { hasRole } = useAuth();
  const [link, setLink] = useState<PaymentLink | null>(null);
  const [registering, setRegistering] = useState(false);
  const state = paymentState(appointment);
  // Registrar recebimento é do financeiro (administrador e recepção).
  const canRegister = hasRole('ADMIN', 'RECEPTIONIST');

  const charge = useMutation({
    mutationFn: () => sendPaymentLink(appointment),
    onSuccess: (data) => {
      setLink(data);
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível gerar a cobrança'),
  });

  if (!state) return null;
  if (state === 'PAID') {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-600">
        <PaymentBadge appointment={appointment} /> Recebimento lançado no financeiro.
      </p>
    );
  }
  if (state === 'PACKAGE_PAID' || state === 'PACKAGE_DUE' || state === 'MONTHLY') {
    const text =
      state === 'PACKAGE_PAID'
        ? `Sessão coberta pelo pacote de ${appointment.package!.sessions} sessões, já pago.`
        : state === 'PACKAGE_DUE'
          ? `Sessão do pacote de ${appointment.package!.sessions} sessões. A cobrança é a do pacote.`
          : appointment.paymentItems?.length
            ? 'Já está na cobrança da mensalidade, em aberto.'
            : 'Entra na cobrança da mensalidade, enviada sozinha no dia combinado.';
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <PaymentBadge appointment={appointment} /> {text}{' '}
        <Link to={`/pacientes/${appointment.patient.id}?aba=cobranca`} className="font-medium text-brand-700 hover:underline">
          Ver cobrança do paciente
        </Link>
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <PaymentBadge appointment={appointment} />
        <Button size="sm" onClick={() => charge.mutate()} loading={charge.isPending}>
          <CreditCard className="size-4" /> {link?.whatsapp?.sent ? 'Enviar a cobrança de novo' : 'Cobrar pelo WhatsApp (PIX ou cartão)'}
        </Button>
        {canRegister && (
          <Button size="sm" variant="secondary" onClick={() => setRegistering(true)}>
            <Wallet className="size-4" /> Registrar recebimento{appointment.paymentMethod ? ` (${METHOD_LABEL[appointment.paymentMethod]})` : ''}
          </Button>
        )}
      </div>
      <EntryFormModal
        open={registering}
        onClose={() => setRegistering(false)}
        preset={{
          type: 'INCOME',
          patient: { id: appointment.patient.id, name: appointment.patient.name },
          appointmentId: appointment.id,
          professionalId: appointment.professional.id,
          amountCents: appointment.priceCents,
          method: appointment.paymentMethod,
        }}
      />
      {link && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>
            PIX {formatMoney(link.pixCents)} · Cartão {formatMoney(link.cardCents)}
          </span>
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
            onClick={() => void navigator.clipboard.writeText(link.url).then(() => toast.success('Link copiado'))}
          >
            <Copy className="size-3.5" /> Copiar link
          </button>
        </div>
      )}
      {link?.whatsapp?.sent && <p className="text-xs font-medium text-emerald-700">Cobrança enviada ao paciente pelo WhatsApp.</p>}
      <p className="text-xs text-slate-500">Quando o paciente pagar, a receita entra no financeiro e o atendimento muda para Pago sozinho.</p>
    </div>
  );
}
