import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, CreditCard, MessageCircle, QrCode } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Spinner } from '@/components/ui/Spinner';
import { loadBookingNotice, markNoticeSent } from '@/features/booking/notice';
import { api, ApiError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import type { PublicPayment } from '@/types';
import { Shell } from './PublicBookingPage';

/** Página que o paciente abre pelo link do WhatsApp: escolhe PIX ou cartão e paga no Mercado Pago. */
export function PublicPaymentPage() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  // Na volta do Mercado Pago a URL traz o resultado (approved, pending, rejected...).
  const returned = params.get('status') ?? params.get('collection_status');

  const query = useQuery({
    queryKey: ['public', 'payment', token],
    queryFn: () => api.get<PublicPayment>(`/public/payments/${encodeURIComponent(token)}`),
    retry: false,
    // Voltou do Mercado Pago e o aviso de pagamento ainda não chegou: confere de novo a cada 4 s.
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' && returned && returned !== 'rejected' && returned !== 'null' ? 4000 : false),
  });

  const checkout = useMutation({
    mutationFn: (method: 'PIX' | 'CARD') => api.post<{ url: string }>(`/public/payments/${encodeURIComponent(token)}/checkout`, { method }),
    onSuccess: ({ url }) => window.location.assign(url),
  });

  const payment = query.data;
  // Veio do agendamento online: depois de pagar, leva ao WhatsApp do profissional para avisar.
  const [notice] = useState(() => loadBookingNotice(token));
  const paid = payment?.status === 'PAID';
  useEffect(() => {
    if (!paid || !notice || !markNoticeSent(token)) return;
    const timer = window.setTimeout(() => window.location.assign(notice.paid), 2500);
    return () => window.clearTimeout(timer);
  }, [paid, notice, token]);

  if (query.isLoading) {
    return (
      <Shell>
        <Spinner className="mx-auto size-6 text-brand-600" />
      </Shell>
    );
  }
  if (!payment) {
    return (
      <Shell>
        <p className="text-center text-slate-600">Link de pagamento não encontrado. Confira o link ou fale com a clínica.</p>
      </Shell>
    );
  }

  const when = payment.startsAt
    ? new Intl.DateTimeFormat('pt-BR', { timeZone: payment.timezone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(
        new Date(payment.startsAt),
      )
    : '';
  const day = new Intl.DateTimeFormat('pt-BR', { timeZone: payment.timezone, day: '2-digit', month: '2-digit' });
  const sessionDays = payment.sessions.map((s) => day.format(new Date(s)));
  /** O que está sendo pago: uma sessão, a mensalidade ou o pacote. */
  const what = payment.title ? (
    <>
      <strong>{payment.title}</strong> com <strong>{payment.professionalName}</strong>
    </>
  ) : (
    <>
      Atendimento de <strong>{when}</strong> com <strong>{payment.professionalName}</strong>
    </>
  );

  if (payment.status === 'PAID') {
    return (
      <Shell title={payment.clinicName}>
        <div className="text-center">
          <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="size-7" />
          </div>
          <h2 className="text-xl font-semibold text-slate-900">Pagamento confirmado</h2>
          <p className="mt-2 text-slate-600">
            Obrigado, {payment.patientFirstName}!{' '}
            {payment.title ? `${payment.title} com ${payment.professionalName}: pago.` : `Seu atendimento de ${when} com ${payment.professionalName} está pago.`}
          </p>
          {notice && <WhatsAppNotice href={notice.paid} label={`Avisar ${notice.professionalName} pelo WhatsApp`} />}
        </div>
      </Shell>
    );
  }

  if (payment.status !== 'PENDING') {
    return (
      <Shell title={payment.clinicName}>
        <p className="text-center text-slate-600">Este link de pagamento expirou. Peça um novo link à clínica.</p>
      </Shell>
    );
  }

  const confirming = returned === 'approved' || returned === 'pending' || returned === 'in_process';
  const sameAmount = payment.pixCents === payment.cardCents;

  return (
    <Shell title={payment.clinicName} subtitle={payment.kind === 'MONTHLY' ? 'Pagamento da mensalidade' : payment.kind === 'PACKAGE' ? 'Pagamento do pacote' : 'Pagamento do atendimento'}>
      <p className="text-slate-700">
        Olá, {payment.patientFirstName}! {what}.
      </p>
      {sessionDays.length > 0 && (
        <p className="mt-2 text-sm text-slate-600">
          {sessionDays.length === 1 ? '1 sessão' : `${sessionDays.length} sessões`}: {sessionDays.join(', ')}
        </p>
      )}

      {confirming && (
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-brand-50 p-3 text-sm text-brand-800">
          <Spinner className="size-4 shrink-0" />
          {returned === 'approved' ? 'Pagamento aprovado! Confirmando com a clínica…' : 'Aguardando a confirmação do pagamento. Se pagou com PIX, isso leva poucos segundos.'}
        </div>
      )}
      {returned === 'rejected' && <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">O pagamento não foi aprovado. Tente de novo ou escolha outra forma.</p>}

      <p className="mt-6 text-sm font-medium text-slate-700">Como prefere pagar?</p>
      <div className="mt-3 grid gap-3">
        <PayOption icon={<QrCode className="size-5" />} title="PIX" detail="Aprovação na hora" amount={payment.pixCents} loading={checkout.isPending && checkout.variables === 'PIX'} onClick={() => checkout.mutate('PIX')} />
        <PayOption
          icon={<CreditCard className="size-5" />}
          title="Cartão de crédito ou débito"
          detail="Crédito em até 12x"
          amount={payment.cardCents}
          loading={checkout.isPending && checkout.variables === 'CARD'}
          onClick={() => checkout.mutate('CARD')}
        />
      </div>
      {checkout.isError && (
        <p className="mt-3 text-sm text-rose-600">{checkout.error instanceof ApiError ? checkout.error.message : 'Não foi possível abrir o pagamento. Tente de novo.'}</p>
      )}
      {notice && (
        <a href={notice.later} className="mt-4 flex items-center justify-center gap-2 text-sm font-medium text-emerald-700 hover:underline">
          <MessageCircle className="size-4" /> Prefiro pagar depois: só avisar {notice.professionalName} pelo WhatsApp
        </a>
      )}
      <p className="mt-6 text-xs text-slate-500">
        O pagamento é feito no ambiente seguro do Mercado Pago. A clínica não vê os dados do seu cartão.
        {payment.passFees && !sameAmount && ' Os valores incluem a taxa de cada forma de pagamento.'}
      </p>
    </Shell>
  );
}

function WhatsAppNotice({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700">
      <MessageCircle className="size-4" /> {label}
    </a>
  );
}

function PayOption({ icon, title, detail, amount, loading, onClick }: { icon: ReactNode; title: string; detail: string; amount: number; loading: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left transition hover:border-brand-300 hover:bg-brand-50/50 disabled:opacity-60"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">{loading ? <Spinner className="size-5" /> : icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-slate-900">{title}</span>
        <span className="block text-xs text-slate-500">{detail}</span>
      </span>
      <span className="font-semibold tabular-nums text-slate-900">{formatMoney(amount)}</span>
    </button>
  );
}
