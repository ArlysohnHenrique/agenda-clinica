import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { centsToInput, formatMoney, parseMoney } from '@/lib/format';
import { Loading } from './OverviewTab';
import { CYCLE_LABEL, formatDateTime, PLAN_LABEL, platformKeys, type Pricing } from './types';

const PRICE_FIELDS = [
  { key: 'proMonthlyCents', label: 'Profissional · mensal' },
  { key: 'proAnnualCents', label: 'Profissional · anual' },
  { key: 'clinicMonthlyCents', label: 'Clínica · mensal' },
  { key: 'clinicAnnualCents', label: 'Clínica · anual' },
] as const;
type PriceKey = (typeof PRICE_FIELDS)[number]['key'];

function bpsToInput(bps: number): string {
  return (bps / 100).toFixed(2).replace('.', ',');
}
function parsePercent(text: string): number | null {
  const n = Number(text.replace(',', '.').trim());
  return Number.isFinite(n) && n >= 0 && n <= 20 ? Math.round(n * 100) : null;
}

/** Preços dos planos e taxas da assinatura (valem para as próximas cobranças). */
export function PricingTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: platformKeys.pricing, queryFn: () => api.get<Pricing>('/platform/pricing') });
  const [prices, setPrices] = useState<Record<PriceKey, string>>({ proMonthlyCents: '', proAnnualCents: '', clinicMonthlyCents: '', clinicAnnualCents: '' });
  const [passFees, setPassFees] = useState(false);
  const [pix, setPix] = useState('');
  const [card, setCard] = useState('');

  useEffect(() => {
    if (!data) return;
    setPrices({
      proMonthlyCents: centsToInput(data.proMonthlyCents),
      proAnnualCents: centsToInput(data.proAnnualCents),
      clinicMonthlyCents: centsToInput(data.clinicMonthlyCents),
      clinicAnnualCents: centsToInput(data.clinicAnnualCents),
    });
    setPassFees(data.passFees);
    setPix(bpsToInput(data.pixFeeBps));
    setCard(bpsToInput(data.cardFeeBps));
  }, [data]);

  const mutation = useMutation({
    mutationFn: (body: Record<string, number | boolean>) => api.put<Pricing>('/platform/pricing', body),
    onSuccess: (saved) => {
      queryClient.setQueryData(platformKeys.pricing, saved);
      void queryClient.invalidateQueries({ queryKey: platformKeys.audit });
      toast.success('Preços salvos. Valem para as próximas cobranças.');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar'),
  });

  if (isLoading || !data) return <Loading />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body: Record<string, number | boolean> = { passFees };
    for (const f of PRICE_FIELDS) {
      const cents = parseMoney(prices[f.key]);
      if (cents === null || Number.isNaN(cents) || cents < 100) return toast.error(`${f.label}: informe um valor a partir de R$ 1,00`);
      body[f.key] = cents;
    }
    const pixBps = parsePercent(pix);
    const cardBps = parsePercent(card);
    if (pixBps === null || cardBps === null) return toast.error('As taxas vão de 0% a 20%');
    body.pixFeeBps = pixBps;
    body.cardFeeBps = cardBps;
    mutation.mutate(body);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="p-5">
        <form onSubmit={submit} className="space-y-5">
          <div>
            <h3 className="font-semibold text-slate-900">Preços dos planos</h3>
            <p className="mt-1 text-sm text-slate-500">Mudanças valem para as próximas cobranças; quem já pagou mantém o período.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {PRICE_FIELDS.map((f) => (
              <Input
                key={f.key}
                label={`${f.label} (R$)`}
                inputMode="decimal"
                value={prices[f.key]}
                onChange={(e) => setPrices((p) => ({ ...p, [f.key]: e.target.value }))}
              />
            ))}
          </div>

          <div className="space-y-3 border-t border-slate-100 pt-4">
            <Checkbox
              label="Repassar a taxa do Mercado Pago a quem assina"
              hint="O valor cobrado sobe para a plataforma receber o preço cheio."
              checked={passFees}
              onChange={(e) => setPassFees(e.target.checked)}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Taxa do PIX (%)" inputMode="decimal" value={pix} onChange={(e) => setPix(e.target.value)} disabled={!passFees} />
              <Input label="Taxa do cartão de crédito (%)" inputMode="decimal" value={card} onChange={(e) => setCard(e.target.value)} disabled={!passFees} />
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">Última mudança: {formatDateTime(data.updatedAt)}</span>
            <Button type="submit" loading={mutation.isPending}>
              Salvar preços
            </Button>
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <h3 className="font-semibold text-slate-900">Quanto a clínica paga hoje</h3>
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="py-2">Plano</th>
              <th className="py-2 text-right">Preço</th>
              <th className="py-2 text-right">No PIX</th>
              <th className="py-2 text-right">No cartão</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.options.map((o) => (
              <tr key={`${o.plan}-${o.cycle}`}>
                <td className="py-2.5">
                  {PLAN_LABEL[o.plan]} · {CYCLE_LABEL[o.cycle].toLowerCase()}
                </td>
                <td className="py-2.5 text-right tabular-nums">{formatMoney(o.baseCents)}</td>
                <td className="py-2.5 text-right tabular-nums">{formatMoney(o.pixCents)}</td>
                <td className="py-2.5 text-right tabular-nums">{formatMoney(o.cardCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-xs text-slate-500">
          A cobrança cai na conta Mercado Pago da plataforma (Configurações → Access Token da plataforma). Pago, o plano é ativado na hora por 1 mês
          ou 1 ano; renovar antes de vencer soma ao período atual.
        </p>
      </Card>
    </div>
  );
}
