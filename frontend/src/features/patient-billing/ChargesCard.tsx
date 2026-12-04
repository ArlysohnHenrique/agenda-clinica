import { format } from 'date-fns';
import { Link } from 'react-router-dom';
import { Badge, Card } from '@/components/ui/misc';
import { formatMoney } from '@/lib/format';
import { useCharges } from '@/lib/queries';
import type { Charge } from '@/types';

const STATUS: Record<Charge['status'], { label: string; className: string }> = {
  PENDING: { label: 'Aguardando', className: 'bg-amber-100 text-amber-800' },
  PAID: { label: 'Pago', className: 'bg-emerald-100 text-emerald-700' },
  CANCELED: { label: 'Cancelada', className: 'bg-slate-100 text-slate-600' },
  EXPIRED: { label: 'Link vencido', className: 'bg-slate-100 text-slate-600' },
};

/**
 * Financeiro: mensalidades e pacotes cobrados nos últimos 60 dias (inclusive os que o sistema mandou sozinho,
 * como as renovações de pacote). Some quando não há nenhum.
 */
export function ChargesCard() {
  const { data = [] } = useCharges();
  if (data.length === 0) return null;
  const pending = data.filter((c) => c.status === 'PENDING');
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <h2 className="font-semibold text-slate-900">Mensalidades e pacotes</h2>
        <p className="text-sm text-slate-500">
          Aguardando pagamento: <strong className="text-slate-900">{pending.length}</strong> · {formatMoney(pending.reduce((s, c) => s + c.baseCents, 0))}
        </p>
      </div>
      <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
        {data.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
            <span className="w-20 shrink-0 text-sm tabular-nums text-slate-500">{format(new Date(c.createdAt), 'dd/MM/yyyy')}</span>
            <span className="min-w-0 flex-1 text-sm text-slate-700">
              {c.patient ? (
                <Link to={`/pacientes/${c.patient.id}?aba=cobranca`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                  {c.patient.name}
                </Link>
              ) : (
                'Paciente removido'
              )}{' '}
              · {c.title}
            </span>
            <span className="text-sm font-medium tabular-nums text-slate-900">{formatMoney(c.baseCents)}</span>
            <Badge className={STATUS[c.status].className}>{STATUS[c.status].label}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}
