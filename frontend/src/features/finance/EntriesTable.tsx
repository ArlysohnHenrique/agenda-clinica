import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Ban, Pencil, Receipt } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { formatDateOnly, formatMoney, METHOD_LABEL } from '@/lib/format';
import { queryKeys } from '@/lib/queries';
import type { FinancialEntry } from '@/types';
import { EntryFormModal } from './EntryFormModal';

export function EntriesTable({ entries, showPatient = true }: { entries: FinancialEntry[]; showPatient?: boolean }) {
  const queryClient = useQueryClient();
  const { hasRole } = useAuth();
  const [editing, setEditing] = useState<FinancialEntry | null>(null);

  const cancel = useMutation({
    mutationFn: (id: string) => api.post<FinancialEntry>(`/finance/entries/${id}/cancel`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.financeAll });
      toast.success('Lançamento cancelado');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao cancelar'),
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="hidden px-5 py-3 font-medium sm:table-cell">Data</th>
            <th className="px-3 py-3 font-medium sm:px-5">Descrição</th>
            <th className="hidden px-5 py-3 font-medium md:table-cell">Forma</th>
            <th className="px-3 py-3 text-right font-medium sm:px-5">Valor</th>
            <th className="px-2 py-3 sm:px-5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {entries.map((entry) => {
            const canceled = !!entry.canceledAt;
            return (
              <tr key={entry.id} className={clsx('hover:bg-slate-50/60', canceled && 'opacity-50')}>
                <td className="hidden whitespace-nowrap px-5 py-3 text-slate-600 sm:table-cell">{formatDateOnly(entry.date)}</td>
                <td className="px-3 py-3 sm:px-5">
                  <p className={clsx('font-medium text-slate-800', canceled && 'line-through')}>
                    {entry.category}
                    {showPatient && entry.patient ? ` · ${entry.patient.name}` : ''}
                  </p>
                  <p className="text-xs text-slate-500">
                    {/* No celular a coluna Data some e a data vem aqui, para os botões caberem na tela. */}
                    <span className="sm:hidden">{formatDateOnly(entry.date)} · </span>
                    {[entry.description, entry.professional?.name].filter(Boolean).join(' · ') || '—'}
                    {canceled && <Badge className="ml-2 bg-rose-50 text-rose-600">Cancelado</Badge>}
                  </p>
                </td>
                <td className="hidden whitespace-nowrap px-5 py-3 text-slate-600 md:table-cell">{METHOD_LABEL[entry.method]}</td>
                <td
                  className={clsx(
                    'whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums sm:px-5',
                    entry.type === 'INCOME' ? 'text-emerald-700' : 'text-rose-700',
                  )}
                >
                  {entry.type === 'EXPENSE' ? '− ' : ''}
                  {formatMoney(entry.amountCents)}
                </td>
                <td className="px-2 py-3 sm:px-5">
                  <div className="flex justify-end gap-1">
                    {entry.type === 'INCOME' && !canceled && (
                      <Link to={`/recibo/${entry.id}`} className="inline-flex h-9 items-center rounded-xl px-3 text-slate-600 hover:bg-slate-100" title="Recibo" aria-label="Abrir recibo">
                        <Receipt className="size-4" />
                      </Link>
                    )}
                    {hasRole('ADMIN') && !canceled && (
                      <Button variant="ghost" size="sm" title="Editar lançamento" aria-label="Editar lançamento" onClick={() => setEditing(entry)}>
                        <Pencil className="size-4" />
                      </Button>
                    )}
                    {hasRole('ADMIN') && !canceled && (
                      <Button variant="ghost" size="sm" title="Cancelar lançamento" aria-label="Cancelar lançamento" onClick={() => window.confirm('Cancelar este lançamento? Ele continuará no histórico.') && cancel.mutate(entry.id)}>
                        <Ban className="size-4" />
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <EntryFormModal open={editing !== null} preset={editing ? { entry: editing } : {}} onClose={() => setEditing(null)} />
    </div>
  );
}
