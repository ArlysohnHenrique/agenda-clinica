import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format, isToday } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Copy, CreditCard, MessageCircle, Wallet } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { EntryFormModal } from '@/features/finance/EntryFormModal';
import { Badge } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { formatMoney, METHOD_LABEL, whatsappLinks } from '@/lib/format';
import { queryKeys, useClinic } from '@/lib/queries';
import type { Appointment, PaymentLink } from '@/types';

type PaymentState = 'PAID' | 'UNPAID' | null;

/** Pago (tem recebimento lançado), A receber (tem valor e ainda não foi pago) ou nada (sem valor / cancelado). */
export function paymentState(appointment: Pick<Appointment, 'priceCents' | 'status' | 'financialEntries'>): PaymentState {
  if (appointment.financialEntries?.length) return 'PAID';
  if (!appointment.priceCents || appointment.status === 'CANCELED') return null;
  return 'UNPAID';
}

export function PaymentBadge({ appointment }: { appointment: Pick<Appointment, 'priceCents' | 'status' | 'financialEntries'> }) {
  const state = paymentState(appointment);
  if (!state) return null;
  return state === 'PAID' ? <Badge className="bg-emerald-100 text-emerald-700">Pago</Badge> : <Badge className="bg-amber-100 text-amber-800">A receber</Badge>;
}

/** Mensagem do WhatsApp com o link e os valores de cada forma de pagamento. */
export function paymentMessage(appointment: Appointment, link: PaymentLink): string {
  const start = new Date(appointment.startsAt);
  const when = isToday(start) ? `hoje às ${format(start, 'HH:mm')}` : format(start, "EEEE, dd/MM 'às' HH:mm", { locale: ptBR });
  const firstName = appointment.patient.name.split(' ')[0];
  const amounts = link.pixCents === link.cardCents ? `Valor: ${formatMoney(link.pixCents)} (PIX ou cartão)` : `PIX: ${formatMoney(link.pixCents)}\nCartão: ${formatMoney(link.cardCents)}`;
  return `Olá, ${firstName}! Segue o link para pagar seu atendimento de ${when} com ${appointment.professional.name}:\n\n${link.url}\n\n${amounts}`;
}

export const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** A clínica usa o WhatsApp do sistema: a cobrança sai sozinha, sem abrir o WhatsApp de quem cobra. */
export function useAutoCharge(): boolean {
  const { data: clinic } = useClinic();
  return clinic?.whatsappMode === 'baileys';
}

/** Abre o WhatsApp da equipe com a mensagem pronta (ou copia, sem telefone). */
async function openManual(appointment: Appointment, link: PaymentLink, popup: Window | null): Promise<void> {
  const message = paymentMessage(appointment, link);
  const links = appointment.patient.phone ? whatsappLinks(appointment.patient.phone, message) : null;
  if (links) {
    if (popup) popup.location.href = links.app;
    else window.location.href = links.app; // whatsapp:// abre o aplicativo sem sair da página
  } else {
    popup?.close();
    await navigator.clipboard.writeText(message);
    toast.success('Paciente sem WhatsApp cadastrado: mensagem com o link copiada');
  }
}

/**
 * Gera o link de pagamento e manda ao paciente.
 * - auto (WhatsApp do sistema): o próprio sistema envia. Se não der (paciente não autorizou, número
 *   desconectado...), avisa o motivo e oferece abrir o WhatsApp da equipe com a mensagem pronta.
 * - manual: abre o WhatsApp da equipe com a mensagem pronta. No celular a janela é aberta antes da
 *   resposta do servidor (senão o navegador bloqueia).
 */
export async function sendPaymentLink(appointment: Appointment, options: { auto?: boolean; preopened?: Window | null } = {}): Promise<PaymentLink> {
  const { auto = false, preopened } = options;
  const popup = auto ? null : preopened !== undefined ? preopened : isMobile() && appointment.patient.phone ? window.open('', '_blank') : null;
  try {
    const link = await api.post<PaymentLink>(`/appointments/${appointment.id}/payment-link`, auto ? { sendWhatsApp: true } : {});
    if (!auto) {
      await openManual(appointment, link, popup);
      return link;
    }
    const firstName = appointment.patient.name.split(' ')[0];
    if (link.whatsapp?.sent) {
      toast.success('Cobrança enviada pelo WhatsApp', { description: `${firstName} recebeu o link para pagar por PIX ou cartão.` });
    } else {
      toast.warning('A cobrança não saiu pelo WhatsApp do sistema', {
        description: `${link.whatsapp?.reason ?? 'Não foi possível enviar'}. Você pode enviar pelo seu WhatsApp.`,
        duration: 20_000,
        action: { label: 'Enviar pelo meu WhatsApp', onClick: () => void openManual(appointment, link, null) },
      });
    }
    return link;
  } catch (error) {
    popup?.close();
    throw error;
  }
}

/** Dentro do agendamento: situação do pagamento e o botão de cobrar pelo WhatsApp. */
export function PaymentActions({ appointment }: { appointment: Appointment }) {
  const queryClient = useQueryClient();
  const { hasRole } = useAuth();
  const [link, setLink] = useState<PaymentLink | null>(null);
  const [registering, setRegistering] = useState(false);
  const auto = useAutoCharge();
  const state = paymentState(appointment);
  // Registrar recebimento é do financeiro (administrador e recepção).
  const canRegister = hasRole('ADMIN', 'RECEPTIONIST');

  const charge = useMutation({
    mutationFn: () => sendPaymentLink(appointment, { auto }),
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

  const message = link ? paymentMessage(appointment, link) : null;
  const web = message && appointment.patient.phone ? whatsappLinks(appointment.patient.phone, message)?.web : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <PaymentBadge appointment={appointment} />
        <Button size="sm" onClick={() => charge.mutate()} loading={charge.isPending}>
          <CreditCard className="size-4" /> {auto && link?.whatsapp?.sent ? 'Enviar a cobrança de novo' : 'Cobrar pelo WhatsApp (PIX ou cartão)'}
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
          {web && (
            <a href={web} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline">
              <MessageCircle className="size-3.5" /> Abrir no WhatsApp Web
            </a>
          )}
          <button
            type="button"
            className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
            onClick={() => void navigator.clipboard.writeText(link.url).then(() => toast.success('Link copiado'))}
          >
            <Copy className="size-3.5" /> Copiar link
          </button>
        </div>
      )}
      {auto && link?.whatsapp?.sent && <p className="text-xs font-medium text-emerald-700">Cobrança enviada ao paciente pelo WhatsApp.</p>}
      <p className="text-xs text-slate-500">Quando o paciente pagar, a receita entra no financeiro e o atendimento muda para Pago sozinho.</p>
    </div>
  );
}
