import { useMutation, useQueryClient } from '@tanstack/react-query';
import { addDays, format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AlertTriangle, CalendarOff, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import { queryKeys, useScheduleBlocks, useTeam } from '@/lib/queries';
import type { ScheduleBlock } from '@/types';

const REASONS = ['Férias', 'Feriado', 'Curso / congresso', 'Licença', 'Compromisso pessoal'];

/** Período do bloqueio em texto: "20/12 a 05/01" ou "20/12, das 12:00 às 14:00". */
export function blockPeriod(b: Pick<ScheduleBlock, 'startsAt' | 'endsAt'>): string {
  const start = new Date(b.startsAt);
  const end = new Date(b.endsAt);
  const allDay = start.getHours() === 0 && start.getMinutes() === 0 && end.getHours() === 0 && end.getMinutes() === 0;
  if (allDay) {
    const last = addDays(end, -1);
    return format(start, 'dd/MM/yyyy') === format(last, 'dd/MM/yyyy') ? format(start, "EEEE, dd/MM", { locale: ptBR }) : `${format(start, 'dd/MM')} a ${format(last, 'dd/MM/yyyy')}`;
  }
  return format(start, 'dd/MM') === format(end, 'dd/MM')
    ? `${format(start, "dd/MM', das' HH:mm")} às ${format(end, 'HH:mm')}`
    : `${format(start, "dd/MM HH:mm")} a ${format(end, "dd/MM HH:mm")}`;
}

/** Bloqueios de agenda: férias, feriados, cursos. Tiram os horários do site e impedem marcar sessões novas. */
export function BlocksModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { user, hasRole } = useAuth();
  const isProfessional = hasRole('PROFESSIONAL');
  const { data: team = [] } = useTeam();
  const professionals = team.filter((m) => m.active && (m.role === 'PROFESSIONAL' || m.role === 'ADMIN'));
  const { data: blocks = [], isLoading } = useScheduleBlocks();

  const today = format(new Date(), 'yyyy-MM-dd');
  const [who, setWho] = useState<string>(isProfessional ? (user?.id ?? '') : 'ALL');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [allDay, setAllDay] = useState(true);
  const [fromTime, setFromTime] = useState('12:00');
  const [toTime, setToTime] = useState('13:00');
  const [reason, setReason] = useState('Férias');

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.scheduleBlocks });
  };
  const create = useMutation({
    mutationFn: () => {
      const startsAt = allDay ? new Date(`${from}T00:00`) : new Date(`${from}T${fromTime}`);
      const endsAt = allDay ? addDays(new Date(`${to}T00:00`), 1) : new Date(`${to}T${toTime}`);
      return api.post<ScheduleBlock>('/schedule-blocks', {
        professionalId: who === 'ALL' ? null : who,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        reason,
      });
    },
    onSuccess: (block) => {
      toast.success('Agenda bloqueada', {
        description: block.affected.length ? `Atenção: ${block.affected.length} sessão(ões) já marcada(s) no período. Veja a lista para remarcar.` : undefined,
      });
      refresh();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível bloquear'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/schedule-blocks/${id}`),
    onSuccess: () => {
      toast.success('Bloqueio removido');
      refresh();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível remover'),
  });
  const canRemove = (b: ScheduleBlock) => !isProfessional || b.professional?.id === user?.id;

  return (
    <Modal open={open} onClose={onClose} title="Bloqueios de agenda" description="Férias, feriados e compromissos: os horários somem do agendamento online e ninguém marca sessão nova no período.">
      <form
        className="space-y-3 rounded-xl bg-slate-50 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        {!isProfessional && (
          <Select label="Agenda" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="ALL">Clínica toda (todos os profissionais)</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="De"
            type="date"
            value={from}
            min={today}
            onChange={(e) => {
              setFrom(e.target.value);
              if (e.target.value > to) setTo(e.target.value);
            }}
          />
          <Input label="Até" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Checkbox label="Dia inteiro" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
        {!allDay && (
          <div className="grid grid-cols-2 gap-3">
            <Input label="Das" type="time" step={300} value={fromTime} onChange={(e) => setFromTime(e.target.value)} />
            <Input label="Às" type="time" step={300} value={toTime} onChange={(e) => setToTime(e.target.value)} />
          </div>
        )}
        <Input label="Motivo" list="block-reasons" maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
        <datalist id="block-reasons">
          {REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
        <Button type="submit" loading={create.isPending} disabled={reason.trim().length < 2}>
          <CalendarOff className="size-4" /> Bloquear
        </Button>
      </form>

      <div className="mt-5">
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Próximos bloqueios</h3>
        {isLoading ? (
          <Spinner className="mx-auto size-5 text-brand-600" />
        ) : blocks.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum bloqueio marcado.</p>
        ) : (
          <ul className="space-y-2">
            {blocks.map((b) => (
              <li key={b.id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {b.reason} · <span className="font-normal text-slate-600">{b.professional?.name ?? 'Clínica toda'}</span>
                    </p>
                    <p className="text-xs text-slate-500">{blockPeriod(b)}</p>
                  </div>
                  {canRemove(b) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Remover bloqueio"
                      loading={remove.isPending && remove.variables === b.id}
                      onClick={() => window.confirm('Remover este bloqueio? Os horários voltam a ficar livres.') && remove.mutate(b.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
                {b.affected.length > 0 && (
                  <div className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                    <p className="flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="size-3.5" /> Sessões já marcadas no período (remarque ou cancele na agenda):
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {b.affected.map((a) => (
                        <li key={a.id}>
                          {format(new Date(a.startsAt), "dd/MM 'às' HH:mm")} · {a.patientName}
                          {!b.professional && ` · ${a.professionalName}`}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
