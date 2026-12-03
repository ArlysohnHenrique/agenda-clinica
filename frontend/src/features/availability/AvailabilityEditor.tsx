import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import { minutesToTime, timeToMinutes, WEEKDAY_LABEL } from '@/lib/format';
import { queryKeys, useAvailability } from '@/lib/queries';
import type { AvailabilityItem } from '@/types';

const SLOT_OPTIONS = [15, 20, 30, 40, 45, 50, 60, 90, 120];
const controlClass =
  'h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100';

/** Grade semanal de atendimento de um profissional (usada no agendamento online). */
export function AvailabilityEditor({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useAvailability(userId);
  const [rows, setRows] = useState<AvailabilityItem[]>([]);

  useEffect(() => {
    if (data) setRows(data.map(({ weekday, startMinute, endMinute, slotMinutes }) => ({ weekday, startMinute, endMinute, slotMinutes })));
  }, [data]);

  const save = useMutation({
    mutationFn: () => api.put<AvailabilityItem[]>(`/users/${userId}/availability`, { items: rows }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.availability(userId) });
      toast.success('Horários salvos');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar horários'),
  });

  const update = (index: number, patch: Partial<AvailabilityItem>) => setRows((current) => current.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  if (isLoading) return <Spinner className="size-5 text-brand-600" />;

  return (
    <div className="space-y-3">
      {rows.length === 0 && <p className="text-sm text-slate-500">Nenhum horário cadastrado. Sem horários, o profissional não aparece no agendamento online.</p>}
      {rows.map((row, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2.5">
          <select aria-label="Dia da semana" className={controlClass} value={row.weekday} onChange={(e) => update(index, { weekday: Number(e.target.value) })}>
            {WEEKDAY_LABEL.map((label, weekday) => (
              <option key={label} value={weekday}>
                {label}
              </option>
            ))}
          </select>
          <input aria-label="Início" type="time" step={300} className={controlClass} value={minutesToTime(row.startMinute)} onChange={(e) => e.target.value && update(index, { startMinute: timeToMinutes(e.target.value) })} />
          <span className="text-sm text-slate-400">às</span>
          <input aria-label="Fim" type="time" step={300} className={controlClass} value={minutesToTime(row.endMinute)} onChange={(e) => e.target.value && update(index, { endMinute: timeToMinutes(e.target.value) })} />
          <select aria-label="Duração de cada atendimento" className={controlClass} value={row.slotMinutes} onChange={(e) => update(index, { slotMinutes: Number(e.target.value) })}>
            {SLOT_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
          <Button variant="ghost" size="sm" aria-label="Remover faixa" onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setRows((current) => [...current, { weekday: 1, startMinute: 8 * 60, endMinute: 12 * 60, slotMinutes: 50 }])}
        >
          <Plus className="size-4" /> Adicionar faixa
        </Button>
        <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>
          Salvar horários
        </Button>
      </div>
    </div>
  );
}
