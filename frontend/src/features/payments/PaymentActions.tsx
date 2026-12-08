import { Badge } from '@/components/ui/misc';
import { api } from '@/lib/api';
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
