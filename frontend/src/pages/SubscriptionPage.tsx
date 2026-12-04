import { useMutation, useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Check, CreditCard, QrCode } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Badge, Card, PageHeader } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { CYCLE_LABEL, PLAN_LABEL, type BillingCycle, type Plan, type PriceOption } from '@/features/platform/types';
import { api, ApiError } from '@/lib/api';
import { formatMoney, METHOD_LABEL } from '@/lib/format';
import type { PaymentMethod } from '@/types';

interface BillingStatus {
  plan: Plan;
  cycle: BillingCycle | null;
  expiresAt: string | null;
  expiredPlan: Plan | null;
  available: boolean;
  passFees: boolean;
  options: PriceOption[];
  history: {
    id: string;
    plan: Plan;
    cycle: BillingCycle;
    paidCents: number;
    method: PaymentMethod | null;
    paidAt: string;
    periodStart: string;
    periodEnd: string;
  }[];
}

// Por enquanto os dois planos liberam os mesmos recursos (limites por plano ainda não definidos).
const FEATURES = ['Agenda e agendamento online', 'Prontuário e documentos no padrão CFP', 'Financeiro e cobrança por link', 'Sala do Meet por sessão'];
const PLAN_INFO: Record<'PROFESSIONAL' | 'CLINIC', { title: string; text: string; features: string[] }> = {
  PROFESSIONAL: { title: 'Profissional', text: 'Para o psicólogo que atende sozinho.', features: FEATURES },
  CLINIC: { title: 'Clínica', text: 'Para clínicas com vários profissionais e recepção.', features: FEATURES },
};

const BR_DATE = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** Assinatura do sistema: plano atual e pagamento pelo Mercado Pago (o plano é ativado sozinho). */
export function SubscriptionPage() {
  const [cycle, setCycle] = useState<BillingCycle>('MONTHLY');
  const { data, isLoading } = useQuery({
    queryKey: ['billing'],
    queryFn: () => api.get<BillingStatus>('/billing'),
    // Voltando do Mercado Pago, o aviso de pagamento pode levar alguns segundos.
    refetchInterval: 15_000,
  });
  const checkout = useMutation({
    mutationFn: (body: { plan: 'PROFESSIONAL' | 'CLINIC'; cycle: BillingCycle; method: 'PIX' | 'CARD' }) => api.post<{ url: string }>('/billing/checkout', body),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível abrir o pagamento'),
  });

  if (isLoading || !data) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner className="size-7 text-brand-600" />
      </div>
    );
  }

  const monthly = (plan: 'PROFESSIONAL' | 'CLINIC') => data.options.find((o) => o.plan === plan && o.cycle === 'MONTHLY')!;

  return (
    <div className="space-y-6">
      <PageHeader title="Assinatura" description="Seu plano do sistema e os pagamentos feitos." />

      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="text-sm text-slate-500">Plano atual</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            {PLAN_LABEL[data.plan]}
            {data.cycle && <span className="ml-2 text-base font-normal text-slate-500">({CYCLE_LABEL[data.cycle].toLowerCase()})</span>}
          </p>
          {data.expiresAt && <p className="mt-1 text-sm text-slate-600">Válido até {BR_DATE(data.expiresAt)}. Renove antes para não perder dias: o novo período soma ao atual.</p>}
          {data.expiredPlan && <p className="mt-1 text-sm text-amber-700">O plano {PLAN_LABEL[data.expiredPlan]} venceu. Renove para continuar com ele.</p>}
        </div>
        <div className="inline-flex rounded-xl bg-slate-100 p-1" role="group" aria-label="Ciclo de cobrança">
          {(['MONTHLY', 'ANNUAL'] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCycle(c)}
              className={clsx('rounded-lg px-4 py-1.5 text-sm font-medium', cycle === c ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}
            >
              {CYCLE_LABEL[c]}
            </button>
          ))}
        </div>
      </Card>

      {!data.available && (
        <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">A assinatura online ainda não está disponível. Fale com o suporte.</Card>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {(['PROFESSIONAL', 'CLINIC'] as const).map((plan) => {
          const option = data.options.find((o) => o.plan === plan && o.cycle === cycle)!;
          const info = PLAN_INFO[plan];
          const current = data.plan === plan;
          const savings = cycle === 'ANNUAL' ? monthly(plan).baseCents * 12 - option.baseCents : 0;
          const busy = checkout.isPending && checkout.variables?.plan === plan;
          return (
            <Card key={plan} className={clsx('flex flex-col p-6', current && 'ring-2 ring-brand-500')}>
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-slate-900">{info.title}</h3>
                {current && <Badge className="bg-brand-50 text-brand-700">seu plano</Badge>}
              </div>
              <p className="mt-1 text-sm text-slate-500">{info.text}</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">
                {formatMoney(option.baseCents)}
                <span className="text-base font-normal text-slate-500">/{cycle === 'ANNUAL' ? 'ano' : 'mês'}</span>
              </p>
              {savings > 0 && <p className="text-sm text-emerald-700">Economia de {formatMoney(savings)} em relação ao mensal</p>}
              <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-600">
                {info.features.map((f) => (
                  <li key={f} className="flex items-center gap-2">
                    <Check className="size-4 text-brand-600" /> {f}
                  </li>
                ))}
              </ul>
              <div className="mt-6 grid gap-2 sm:grid-cols-2">
                <Button
                  disabled={!data.available || checkout.isPending}
                  loading={busy && checkout.variables?.method === 'PIX'}
                  onClick={() => checkout.mutate({ plan, cycle, method: 'PIX' })}
                >
                  <QrCode className="size-4" /> PIX {data.passFees && formatMoney(option.pixCents)}
                </Button>
                <Button
                  variant="secondary"
                  disabled={!data.available || checkout.isPending}
                  loading={busy && checkout.variables?.method === 'CARD'}
                  onClick={() => checkout.mutate({ plan, cycle, method: 'CARD' })}
                >
                  <CreditCard className="size-4" /> Cartão {data.passFees && formatMoney(option.cardCents)}
                </Button>
              </div>
              {data.passFees && <p className="mt-2 text-xs text-slate-500">O valor no PIX e no cartão inclui a taxa do Mercado Pago.</p>}
            </Card>
          );
        })}
      </div>

      <Card className="p-5">
        <h3 className="font-semibold text-slate-900">Pagamentos</h3>
        {data.history.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">Nenhum pagamento ainda. Depois de pagar, o plano é ativado em instantes e aparece aqui.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {data.history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span>
                  {PLAN_LABEL[h.plan]} {CYCLE_LABEL[h.cycle].toLowerCase()} · {BR_DATE(h.periodStart)} a {BR_DATE(h.periodEnd)}
                </span>
                <span className="text-slate-600">
                  {formatMoney(h.paidCents)} {h.method ? `· ${METHOD_LABEL[h.method]}` : ''} · pago em {BR_DATE(h.paidAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
