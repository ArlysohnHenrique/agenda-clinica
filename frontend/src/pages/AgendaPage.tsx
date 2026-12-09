import { addDays, addMinutes, format, isSameDay, isToday, startOfDay, startOfWeek } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { clsx } from 'clsx';
import { CalendarOff, ChevronLeft, ChevronRight, Link2, ListOrdered, Plus } from 'lucide-react';
import { useQueries } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/misc';
import { AppointmentFormModal, type AppointmentModalState } from '@/features/agenda/AppointmentFormModal';
import { combineAvailability, unavailableRanges, type MinuteRange } from '@/features/agenda/availability';
import { layoutDay, splitFreedSlots } from '@/features/agenda/layout';
import { api } from '@/lib/api';
import { PATIENT_REPLY_LABEL, STATUS_LABEL } from '@/lib/format';
import { queryKeys, useAppointments, useScheduleBlocks, useTeam } from '@/lib/queries';
import type { Appointment, AvailabilityItem, ScheduleBlock } from '@/types';
import { BlocksModal } from '@/features/agenda/BlocksModal';
import { BookingLinkModal } from '@/features/agenda/BookingLinkModal';
import { WaitlistModal } from '@/features/agenda/WaitlistModal';
import { AppointmentQuickMenu } from '@/features/agenda/AppointmentQuickMenu';
import { RegisterPaymentModal } from '@/features/agenda/appointmentActions';

const DAY_START_HOUR = 7;
const DAY_END_HOUR = 21;
const HOUR_PX = 64;
const SLOT_MINUTES = 15;
// Listras cinza-claro: horário em que o profissional não atende.
const OFF_HOURS_STYLE = {
  backgroundColor: 'rgba(148, 163, 184, 0.08)',
  backgroundImage: 'repeating-linear-gradient(135deg, rgba(148, 163, 184, 0.18) 0 6px, transparent 6px 12px)',
};
// Bloqueio de agenda (férias, feriado): listras mais fortes.
const BLOCK_STYLE = {
  backgroundColor: 'rgba(100, 116, 139, 0.12)',
  backgroundImage: 'repeating-linear-gradient(45deg, rgba(100, 116, 139, 0.22) 0 4px, transparent 4px 10px)',
};
const HOURS = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR }, (_, i) => DAY_START_HOUR + i);

type View = 'day' | 'week';

export function AgendaPage() {
  const { hasRole, user } = useAuth();
  const { data: team = [] } = useTeam();
  const [view, setView] = useState<View>(() => (window.matchMedia('(min-width: 1024px)').matches ? 'week' : 'day'));
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [professionalId, setProfessionalId] = useState('');
  const [modal, setModal] = useState<AppointmentModalState>({ mode: 'closed' });
  const [blocksOpen, setBlocksOpen] = useState(false);
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [bookingLinkOpen, setBookingLinkOpen] = useState(false);
  // Recebimento lançado pelo menu rápido de um horário.
  const [registering, setRegistering] = useState<Appointment | null>(null);

  const days = useMemo(() => {
    if (view === 'day') return [anchor];
    const first = startOfWeek(anchor, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(first, i));
  }, [anchor, view]);

  const range = { from: days[0].toISOString(), to: addDays(days[days.length - 1], 1).toISOString() };
  const { data: appointments = [] } = useAppointments({ ...range, professionalId: professionalId || undefined });

  const professionals = team.filter((m) => m.active && (m.role === 'PROFESSIONAL' || m.role === 'ADMIN'));

  // Horários de atendimento de quem aparece na agenda (na visão "Todos", de todos os profissionais).
  const shownIds = hasRole('PROFESSIONAL') ? (user ? [user.id] : []) : professionalId ? [professionalId] : professionals.map((p) => p.id);
  const availabilityQueries = useQueries({
    queries: shownIds.map((id) => ({
      queryKey: queryKeys.availability(id),
      queryFn: () => api.get<AvailabilityItem[]>(`/users/${id}/availability`),
    })),
  });
  const availability = combineAvailability(availabilityQueries.map((q) => q.data));
  // Bloqueios que valem para quem aparece na agenda (os da clínica toda valem para todos).
  const { data: allBlocks = [] } = useScheduleBlocks(range.from);
  const blocks = allBlocks.filter((b) => !b.professional || (shownIds.length === 1 ? b.professional.id === shownIds[0] : shownIds.includes(b.professional.id)));
  const shownName = shownIds.length === 1 ? (professionals.find((p) => p.id === shownIds[0])?.name ?? user?.name) : null;

  const step = view === 'day' ? 1 : 7;

  const title =
    view === 'day'
      ? format(anchor, "EEEE, d 'de' MMMM", { locale: ptBR })
      : `${format(days[0], "d 'de' MMM", { locale: ptBR })} – ${format(days[6], "d 'de' MMM yyyy", { locale: ptBR })}`;

  const openCreateAt = (day: Date, event: MouseEvent<HTMLDivElement>) => {
    const offsetY = event.clientY - event.currentTarget.getBoundingClientRect().top;
    const minutes = Math.floor((offsetY / HOUR_PX) * 60 / SLOT_MINUTES) * SLOT_MINUTES;
    const minuteOfDay = DAY_START_HOUR * 60 + minutes;
    const blocked = unavailableRanges(availability, day.getDay(), DAY_START_HOUR * 60, DAY_END_HOUR * 60).some(([start, end]) => minuteOfDay >= start && minuteOfDay < end);
    if (blocked) {
      toast.info(shownName ? `Fora do horário de atendimento de ${shownName}` : 'Nenhum profissional atende neste horário', {
        description: 'Para um encaixe, use o botão Agendar.',
      });
      return;
    }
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
            {/* Em telas médias (com o menu lateral) só o ícone, para tudo caber numa linha; o nome aparece ao passar o mouse. */}
            <Button variant="secondary" size="sm" onClick={() => setBlocksOpen(true)} aria-label="Bloqueios" title="Bloqueios (férias, feriados)">
              <CalendarOff className="size-4" /> <span className="lg:max-2xl:hidden">Bloqueios</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setWaitlistOpen(true)} aria-label="Lista de espera" title="Lista de espera">
              <ListOrdered className="size-4" /> <span className="lg:max-2xl:hidden">Lista de espera</span>
            </Button>
            {/* Agendar + link do autoagendamento (o paciente marca sozinho) lado a lado, num botão só. */}
            <div className="flex">
              <Button className="rounded-r-none!" onClick={() => setModal({ mode: 'create', start: nextRoundedSlot(anchor) })}>
                <Plus className="size-4" /> Agendar
              </Button>
              <Button
                className="rounded-l-none! border-l border-white/30 px-3!"
                onClick={() => setBookingLinkOpen(true)}
                aria-label="Link do autoagendamento"
                title="Link do autoagendamento: mandar para os pacientes marcarem sozinhos"
              >
                <Link2 className="size-4" />
              </Button>
            </div>
          </>
        }
      />

      {availability && (
        <p className="mb-3 flex items-center gap-2 text-xs text-slate-500">
          <span className="inline-block size-3.5 rounded border border-slate-200" style={OFF_HOURS_STYLE} />
          {shownName ? `Fora do horário de atendimento de ${shownName}` : 'Nenhum profissional atende'}
        </p>
      )}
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
                  offHours={unavailableRanges(availability, day.getDay(), DAY_START_HOUR * 60, DAY_END_HOUR * 60)}
                  blocks={blocks.filter((b) => new Date(b.startsAt) < addDays(day, 1) && new Date(b.endsAt) > day)}
                  // Na visão "Todos", o bloqueio de um profissional não fecha a coluna inteira.
                  partialBlocks={shownIds.length > 1}
                  onEmptyClick={(event) => openCreateAt(day, event)}
                  onAppointmentClick={(appointment) => setModal({ mode: 'edit', appointment })}
                  onRegister={setRegistering}
                />
              ))}
            </div>
          </div>
        </div>
      </Card>

      <AppointmentFormModal state={modal} onClose={() => setModal({ mode: 'closed' })} />
      {blocksOpen && <BlocksModal open onClose={() => setBlocksOpen(false)} />}
      {waitlistOpen && <WaitlistModal open onClose={() => setWaitlistOpen(false)} />}
      {bookingLinkOpen && <BookingLinkModal open onClose={() => setBookingLinkOpen(false)} />}
      <RegisterPaymentModal appointment={registering} onClose={() => setRegistering(null)} />
    </>
  );
}

interface DayColumnProps {
  day: Date;
  appointments: Appointment[];
  /** Trechos fora do horário de atendimento (minutos do dia). */
  offHours: MinuteRange[];
  /** Bloqueios de agenda que cruzam este dia. */
  blocks: ScheduleBlock[];
  /** Bloqueio de um só profissional numa agenda com vários: mostra, mas não impede clicar. */
  partialBlocks: boolean;
  onEmptyClick: (event: MouseEvent<HTMLDivElement>) => void;
  onAppointmentClick: (appointment: Appointment) => void;
  onRegister: (appointment: Appointment) => void;
}

function DayColumn({ day, appointments, offHours, blocks, partialBlocks, onEmptyClick, onAppointmentClick, onRegister }: DayColumnProps) {
  const { positioned, freed } = useMemo(() => {
    const { active, freed } = splitFreedSlots(appointments);
    return { positioned: layoutDay(active), freed };
  }, [appointments]);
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

      {offHours.map(([start, end]) => (
        <div
          key={start}
          className="pointer-events-none absolute inset-x-0 cursor-not-allowed"
          style={{ ...OFF_HOURS_STYLE, top: ((start - DAY_START_HOUR * 60) / 60) * HOUR_PX, height: ((end - start) / 60) * HOUR_PX }}
          aria-hidden
        />
      ))}

      {blocks.map((b) => {
        const top = Math.max(0, toPx(new Date(b.startsAt)));
        const bottom = Math.min(HOURS.length * HOUR_PX, toPx(new Date(b.endsAt)));
        if (bottom <= top) return null;
        const whole = !b.professional || !partialBlocks;
        return (
          <div
            key={b.id}
            role={whole ? 'button' : undefined}
            tabIndex={whole ? -1 : undefined}
            className={clsx('absolute inset-x-0 overflow-hidden px-1.5 pt-1 text-[11px] font-medium text-slate-600', whole ? 'cursor-not-allowed' : 'pointer-events-none')}
            style={{ ...BLOCK_STYLE, top, height: bottom - top }}
            title={`Agenda bloqueada: ${b.reason}${b.professional ? ` (${b.professional.name})` : ' (clínica toda)'}`}
            onClick={(event) => {
              event.stopPropagation();
              toast.info(`Agenda bloqueada: ${b.reason}`, { description: 'Remova o bloqueio em "Bloqueios" para marcar neste período.' });
            }}
          >
            <span className="rounded bg-white/80 px-1">
              {b.reason}
              {b.professional && partialBlocks ? ` · ${b.professional.name.split(' ')[0]}` : ''}
            </span>
          </div>
        );
      })}

      {isToday(day) && <NowLine toPx={toPx} />}

      {/* Canceladas e faltas: faixa estreita no canto, o resto do horário fica livre para marcar outra sessão. */}
      {freed.map((appointment) => {
        const top = Math.max(0, toPx(new Date(appointment.startsAt)));
        const height = Math.max(24, toPx(new Date(appointment.endsAt)) - top - 2);
        return (
          <button
            key={appointment.id}
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onAppointmentClick(appointment);
            }}
            className="absolute right-0.5 w-[28%] min-w-6 max-w-28 overflow-hidden rounded-md border-l-2 bg-slate-50 px-1 py-0.5 text-left text-[10px] text-slate-400 line-through opacity-80 ring-1 ring-slate-200 transition hover:opacity-100"
            style={{ top, height, borderLeftColor: appointment.professional.color }}
            title={`${appointment.patient.name} · ${STATUS_LABEL[appointment.status]} — horário livre, clique ao lado para marcar outra sessão`}
          >
            <span className="block truncate">{appointment.patient.name.split(' ')[0]}</span>
          </button>
        );
      })}

      {positioned.map(({ appointment, lane, lanes }) => {
        const start = new Date(appointment.startsAt);
        const end = new Date(appointment.endsAt);
        const top = Math.max(0, toPx(start));
        const height = Math.max(24, toPx(end) - toPx(start) - 2);
        const muted = appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW';
        const pending = appointment.status === 'PENDING';

        return (
          <div
            key={appointment.id}
            className="group absolute"
            style={{ top, height, left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}
          >
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onAppointmentClick(appointment);
              }}
              className={clsx(
                'size-full overflow-hidden rounded-lg border-l-4 px-2 py-1 text-left text-xs shadow-sm transition hover:shadow-md',
                muted && 'opacity-50 line-through',
                pending && 'border-dashed ring-1 ring-violet-300',
              )}
              style={{ borderLeftColor: appointment.professional.color, backgroundColor: `${appointment.professional.color}1a` }}
            title={`${appointment.patient.name} · ${STATUS_LABEL[appointment.status]}${appointment.financialEntries?.length ? ' · Pago' : ''}${
              appointment.patientReply ? ` · ${PATIENT_REPLY_LABEL[appointment.patientReply]}` : ''
            }`}
          >
            <p className="truncate font-semibold text-slate-800">
              {pending && (
                <span className="mr-1 rounded bg-violet-200 px-1 text-[10px] font-bold text-violet-900" aria-label="Aguardando aprovação">
                  ?
                </span>
              )}
              {/* Pediu para remarcar pelo WhatsApp: a clínica precisa combinar o novo horário. */}
              {appointment.patientReply === 'RESCHEDULE' && !muted && (
                <span className="mr-1 rounded bg-amber-200 px-1 text-[10px] font-bold text-amber-900" aria-label="Pediu para remarcar">
                  ↻
                </span>
              )}
              {appointment.patientReply === 'CONFIRMED' && !muted && (
                <span className="mr-1 text-emerald-700" aria-label="Confirmou pelo WhatsApp">
                  ✓
                </span>
              )}
              {appointment.patient.name}
            </p>
            <p className="truncate text-slate-600">
              {format(start, 'HH:mm')} – {format(end, 'HH:mm')}
            </p>
            </button>
            {/* Ações rápidas: aparece ao passar o mouse (no celular, sempre). */}
            <AppointmentQuickMenu
              appointment={appointment}
              onOpen={() => onAppointmentClick(appointment)}
              onRegister={() => onRegister(appointment)}
              className="absolute right-1 top-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
            />
          </div>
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
