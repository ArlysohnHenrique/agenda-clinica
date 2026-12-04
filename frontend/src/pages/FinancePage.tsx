import { addMonths, endOfMonth, format, startOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Minus, Plus, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { EntriesTable } from '@/features/finance/EntriesTable';
import { EntryFormModal, type EntryPreset } from '@/features/finance/EntryFormModal';
import { ChargesCard } from '@/features/patient-billing/ChargesCard';
import { formatMoney, METHOD_LABEL } from '@/lib/format';
import { useEntries, useSummary } from '@/lib/queries';
import type { MonthlySummary } from '@/types';

export function FinancePage() {
  const { hasRole } = useAuth();
  const isAdmin = hasRole('ADMIN');
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [preset, setPreset] = useState<EntryPreset | null>(null);

  const monthKey = format(month, 'yyyy-MM');
  const { data: entries = [], isLoading } = useEntries({
    from: format(month, 'yyyy-MM-dd'),
    to: format(endOfMonth(month), 'yyyy-MM-dd'),
  });
  const { data: summary } = useSummary(monthKey, isAdmin);
  const label = format(month, "MMMM 'de' yyyy", { locale: ptBR });

  return (
    <>
      <PageHeader
        title="Financeiro"
        description={label.charAt(0).toUpperCase() + label.slice(1)}
        actions={
          <>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" onClick={() => setMonth((m) => addMonths(m, -1))} aria-label="Mês anterior">
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setMonth(startOfMonth(new Date()))}>
                Este mês
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setMonth((m) => addMonths(m, 1))} aria-label="Próximo mês">
                <ChevronRight className="size-4" />
              </Button>
            </div>
            {isAdmin && (
              <Button variant="secondary" onClick={() => setPreset({ type: 'EXPENSE' })}>
                <Minus className="size-4" /> Despesa
              </Button>
            )}
            <Button onClick={() => setPreset({ type: 'INCOME' })}>
              <Plus className="size-4" /> Recebimento
            </Button>
          </>
        }
      />

      {isAdmin && summary && <SummaryBlock summary={summary} />}

      <ChargesCard />

      <Card>
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Lançamentos do mês</h2>
        </div>
        {isLoading ? (
          <div className="grid place-items-center py-16">
            <Spinner className="size-6 text-brand-600" />
          </div>
        ) : entries.length === 0 ? (
          <EmptyState icon={Wallet} title="Nenhum lançamento neste mês" description="Registre recebimentos aqui ou pela ficha do paciente." />
        ) : (
          <EntriesTable entries={entries} />
        )}
      </Card>

      <EntryFormModal open={preset !== null} preset={preset ?? {}} onClose={() => setPreset(null)} />
    </>
  );
}

function SummaryBlock({ summary }: { summary: MonthlySummary }) {
  const a = summary.appointments;
  return (
    <div className="mb-6 space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={TrendingUp} label="Entradas" value={formatMoney(summary.incomeCents)} tone="text-emerald-700" />
        <Stat icon={TrendingDown} label="Saídas" value={formatMoney(summary.expenseCents)} tone="text-rose-700" />
        <Stat icon={Wallet} label="Saldo" value={formatMoney(summary.balanceCents)} tone={summary.balanceCents < 0 ? 'text-rose-700' : 'text-slate-900'} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Breakdown title="Recebido por forma de pagamento" rows={summary.incomeByMethod.map((r) => ({ label: METHOD_LABEL[r.method], cents: r.cents }))} />
        <Breakdown title="Recebido por profissional" rows={summary.incomeByProfessional.map((r) => ({ label: r.name, cents: r.cents }))} />
        <Card className="p-5">
          <h3 className="text-sm font-semibold text-slate-900">Atendimentos no mês</h3>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <Metric label="Total" value={a.total} />
            <Metric label="Atendidos" value={a.completed} />
            <Metric label="Faltas" value={a.noShow} />
            <Metric label="Cancelados" value={a.canceled} />
          </dl>
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            Comparecimento: <strong className="text-slate-900">{a.attendanceRate === null ? '—' : `${a.attendanceRate.toLocaleString('pt-BR')}%`}</strong>
          </p>
        </Card>
      </div>
      {summary.expenseByCategory.length > 0 && (
        <Breakdown title="Despesas por categoria" tone="bg-rose-500" rows={summary.expenseByCategory.map((r) => ({ label: r.category, cents: r.cents }))} />
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }: { icon: typeof Wallet; label: string; value: string; tone: string }) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{label}</p>
        <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600">
          <Icon className="size-[18px]" />
        </span>
      </div>
      <p className={`mt-3 text-2xl font-semibold tabular-nums tracking-tight ${tone}`}>{value}</p>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}

/** Barras horizontais simples (HTML), proporcionais ao maior valor. */
function Breakdown({ title, rows, tone = 'bg-brand-500' }: { title: string; rows: { label: string; cents: number }[]; tone?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.cents));
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">Sem dados neste mês.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((r) => (
            <li key={r.label}>
              <div className="flex justify-between gap-3 text-sm">
                <span className="truncate text-slate-600">{r.label}</span>
                <span className="whitespace-nowrap font-medium tabular-nums text-slate-900">{formatMoney(r.cents)}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-slate-100">
                <div className={`h-2 rounded-full ${tone}`} style={{ width: `${(r.cents / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
