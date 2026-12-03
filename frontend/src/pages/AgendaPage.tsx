import { addDays, addMinutes, format, isSameDay, isToday, startOfDay, startOfWeek } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { clsx } from 'clsx';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/misc';
import { AppointmentFormModal, type AppointmentModalState } from '@/features/agenda/AppointmentFormModal';
import { layoutDay } from '@/features/agenda/layout';
import { STATUS_LABEL } from '@/lib/format';
import { useAppointments, useTeam } from '@/lib/queries';
import type { Appointment } from '@/types';

const DAY_START_HOUR = 7;
const DAY_END_HOUR = 21;
const HOUR_PX = 64;
const SLOT_MINUTES = 15;
const HOURS = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR }, (_, i) => DAY_START_HOUR + i);

type View = 'day' | 'week';

export function AgendaPage() {
  const { hasRole } = useAuth();
  const { data: team = [] } = useTeam();
  const [view, setView] = useState<View>(() => (window.matchMedia('(min-width: 1024px)').matches ? 'week' : 'day'));
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [professionalId, setProfessionalId] = useState('');
  const [modal, setModal] = useState<AppointmentModalState>({ mode: 'closed' });

  const days = useMemo(() => {
    if (view === 'day') return [anchor];
    const first = startOfWeek(anchor, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(first, i));
  }, [anchor, view]);

  const range = { from: days[0].toISOString(), to: addDays(days[days.length - 1], 1).toISOString() };
  const { data: appointments = [] } = useAppointments({ ...range, professionalId: professionalId || undefined });

  const professionals = team.filter((m) => m.active && (m.role === 'PROFESSIONAL' || m.role === 'ADMIN'));
  const step = view === 'day' ? 1 : 7;

  const title =
    view === 'day'
      ? format(anchor, "EEEE, d 'de' MMMM", { locale: ptBR })
      : `${format(days[0], "d 'de' MMM", { locale: ptBR })} – ${format(days[6], "d 'de' MMM yyyy", { locale: ptBR })}`;

  const openCreateAt = (day: Date, event: MouseEvent<HTMLDivElement>) => {
    const offsetY = event.clientY - event.currentTarget.getBoundingClientRect().top;
    const minutes = Math.floor((offsetY / HOUR_PX) * 60 / SLOT_MINUTES) * SLOT_MINUTES;
    setModal({ mode: 'create', start: addMinutes(day, DAY_START_HOUR * 60 + minutes) });
  };

  return (
    <>
      <PageHeader
        title="Agenda"
        description={title.charAt(0).toUpperCase() + title.slice(1)}
        actions={
          <>
            {!hasRole('PROFESSIONAL') && (
              <select
                value={professionalId}
                onChange={(e) => setProfessionalId(e.target.value)}
                aria-label="Filtrar por profissional"
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100"
              >
                <option value="">Todos os profissionais</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex rounded-xl bg-slate-100 p-1 text-sm">
              {(['day', 'week'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={clsx('rounded-lg px-3 py-1.5 font-medium', view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}
                >
                  {v === 'day' ? 'Dia' : 'Semana'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" onClick={() => setAnchor((d) => addDays(d, -step))} aria-label="Anterior">
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setAnchor(startOfDay(new Date()))}>
                Hoje
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setAnchor((d) => addDays(d, step))} aria-label="Próximo">
                <ChevronRight className="size-4" />
              </Button>
            </div>
            <Button onClick={() => setModal({ mode: 'create', start: nextRoundedSlot(anchor) })}>
              <Plus className="size-4" /> Agendar
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <div className={clsx(view === 'week' && 'min-w-[860px]')}>
            {/* Cabeçalho dos dias */}
            <div className="grid border-b border-slate-100" style={{ gridTemplateColumns: `64px repeat(${days.length}, 1fr)` }}>
              <div />
              {days.map((day) => (
                <div key={day.toISOString()} className="px-2 py-3 text-center">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{format(day, 'EEE', { locale: ptBR })}</p>
                  <p
                    className={clsx(
                      'mx-auto mt-1 grid size-8 place-items-center rounded-full text-sm font-semibold',
                      isToday(day) ? 'bg-brand-600 text-white' : 'text-slate-800',
                    )}
                  >
                    {format(day, 'd')}
                  </p>
                </div>
              ))}
            </div>

            {/* Grade de horários */}
            <div className="grid max-h-[calc(100vh-260px)] overflow-y-auto" style={{ gridTemplateColumns: `64px repeat(${days.length}, 1fr)` }}>
              <div className="relative" style={{ height: HOURS.length * HOUR_PX }}>
                {HOURS.map((hour, i) => (
                  <span key={hour} className="absolute right-2 -translate-y-2 text-xs text-slate-400" style={{ top: i * HOUR_PX }}>
                    {i === 0 ? '' : `${String(hour).padStart(2, '0')}:00`}
                  </span>
                ))}
              </div>

              {days.map((day) => (
                <DayColumn
                  key={day.toISOString()}
                  day={day}
                  appointments={appointments.filter((a) => isSameDay(new Date(a.startsAt), day))}
                  onEmptyClick={(event) => openCreateAt(day, event)}
                  onAppointmentClick={(appointment) => setModal({ mode: 'edit', appointment })}
                />
              ))}
            </div>
          </div>
        </div>
      </Card>

      <AppointmentFormModal state={modal} onClose={() => setModal({ mode: 'closed' })} />
    </>
  );
}

interface DayColumnProps {
  day: Date;
  appointments: Appointment[];
  onEmptyClick: (event: MouseEvent<HTMLDivElement>) => void;
  onAppointmentClick: (appointment: Appointment) => void;
}

function DayColumn({ day, appointments, onEmptyClick, onAppointmentClick }: DayColumnProps) {
  const positioned = useMemo(() => layoutDay(appointments), [appointments]);
  const dayStart = addMinutes(day, DAY_START_HOUR * 60).getTime();
  const toPx = (date: Date) => ((date.getTime() - dayStart) / 3_600_000) * HOUR_PX;

  return (
    <div
      className="relative cursor-pointer border-l border-slate-100"
      style={{ height: HOURS.length * HOUR_PX }}
      onClick={onEmptyClick}
      role="presentation"
    >
      {HOURS.map((hour, i) => (
        <div key={hour} className="absolute inset-x-0 border-t border-slate-100" style={{ top: i * HOUR_PX }} />
      ))}

      {isToday(day) && <NowLine toPx={toPx} />}

      {positioned.map(({ appointment, lane, lanes }) => {
        const start = new Date(appointment.startsAt);
        const end = new Date(appointment.endsAt);
        const top = Math.max(0, toPx(start));
        const height = Math.max(24, toPx(end) - toPx(start) - 2);
        const muted = appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW';

        return (
          <button
            key={appointment.id}
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onAppointmentClick(appointment);
            }}
            className={clsx(
              'absolute overflow-hidden rounded-lg border-l-4 px-2 py-1 text-left text-xs shadow-sm transition hover:shadow-md',
              muted && 'opacity-50 line-through',
            )}
            style={{
              top,
              height,
              left: `calc(${(lane / lanes) * 100}% + 2px)`,
              width: `calc(${100 / lanes}% - 4px)`,
              borderLeftColor: appointment.professional.color,
              backgroundColor: `${appointment.professional.color}1a`,
            }}
            title={`${appointment.patient.name} · ${STATUS_LABEL[appointment.status]}${appointment.financialEntries?.length ? ' · Pago' : ''}`}
          >
            <p className="truncate font-semibold text-slate-800">{appointment.patient.name}</p>
            <p className="truncate text-slate-600">
              {format(start, 'HH:mm')} – {format(end, 'HH:mm')}
            </p>
          </button>
        );
      })}
    </div>
  );
}

function NowLine({ toPx }: { toPx: (date: Date) => number }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const top = toPx(now);
  if (top < 0 || top > HOURS.length * HOUR_PX) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top }}>
      <span className="-ml-1 size-2 rounded-full bg-rose-500" />
      <span className="h-px flex-1 bg-rose-500" />
    </div>
  );
}

/** Próximo horário "redondo" (múltiplo de 15 min) no dia escolhido. */
function nextRoundedSlot(day: Date): Date {
  const now = new Date();
  if (!isSameDay(day, now)) return addMinutes(day, 9 * 60);
  const minutes = Math.ceil((now.getHours() * 60 + now.getMinutes()) / SLOT_MINUTES) * SLOT_MINUTES;
  return addMinutes(startOfDay(now), minutes);
}
