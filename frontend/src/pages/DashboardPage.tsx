import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { addDays, addMonths, format, startOfDay, startOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarX2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  UsersRound,
  Video,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Avatar, Badge, Card, EmptyState } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { AppointmentFormModal, type AppointmentModalState } from '@/features/agenda/AppointmentFormModal';
import { VideoCallActions } from '@/features/agenda/VideoCallActions';
import { formatPhone, STATUS_LABEL, STATUS_STYLE } from '@/lib/format';
import { PaymentBadge } from '@/features/payments/PaymentActions';
import { api } from '@/lib/api';
import { LIVE, useAppointments, usePendingApprovals } from '@/lib/queries';
import type { Appointment, AppointmentsSummary } from '@/types';
import { ApprovalActions } from '@/features/agenda/ApprovalActions';

type Period = 'day' | 'month' | 'all';
const PERIODS: { value: Period; label: string }[] = [
  { value: 'day', label: 'Hoje' },
  { value: 'month', label: 'Mês' },
  { value: 'all', label: 'Total' },
];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function DashboardPage() {
  const { user } = useAuth();
  const [modal, setModal] = useState<AppointmentModalState>({ mode: 'closed' });

  const today = useMemo(() => startOfDay(new Date()), []);
  const { data: appointments = [], isLoading } = useAppointments({
    from: today.toISOString(),
    to: addDays(today, 1).toISOString(),
  });
  // Números do topo: hoje, um mês (navegável) ou desde sempre.
  const [period, setPeriod] = useState<Period>('day');
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const range =
    period === 'day'
      ? { from: today.toISOString(), to: addDays(today, 1).toISOString() }
      : period === 'month'
        ? { from: month.toISOString(), to: addMonths(month, 1).toISOString() }
        : {};
  // Fica sob "appointments": qualquer mudança na agenda atualiza os números.
  const { data: summary } = useQuery({
    queryKey: ['appointments', 'summary', range],
    queryFn: () => api.get<AppointmentsSummary>('/appointments/summary', range),
    ...LIVE,
  });
  const monthLabel = capitalizeFirst(format(month, "MMMM 'de' yyyy", { locale: ptBR }));
  const suffix = period === 'day' ? 'hoje' : period === 'month' ? 'no mês' : 'no total';
  const value = (key: keyof AppointmentsSummary) => summary?.[key] ?? '—';

  const active = appointments.filter((a) => a.status !== 'CANCELED' && a.status !== 'NO_SHOW');
  const now = Date.now();
  const next = active.find((a) => new Date(a.startsAt).getTime() >= now && a.status !== 'COMPLETED');

  const firstName = user?.name.split(' ')[0] ?? '';
  // "Quinta-feira, 3 de dezembro" (o CSS capitalize deixaria "Quinta-Feira, 3 De Dezembro").
  const dateLabel = capitalizeFirst(format(today, "EEEE, d 'de' MMMM", { locale: ptBR }));

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-slate-500">{dateLabel}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            {greeting()}, {firstName}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {period === 'month' && (
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" onClick={() => setMonth((m) => addMonths(m, -1))} aria-label="Mês anterior">
                <ChevronLeft className="size-4" />
              </Button>
              {/* O nome do mês abre o seletor de mês do navegador. */}
              <label className="relative inline-flex h-9 cursor-pointer items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {monthLabel}
                <input
                  type="month"
                  aria-label="Escolher o mês"
                  className="absolute inset-0 cursor-pointer opacity-0"
                  value={format(month, 'yyyy-MM')}
                  onChange={(e) => {
                    const [y, m] = e.target.value.split('-').map(Number);
                    if (y && m) setMonth(new Date(y, m - 1, 1));
                  }}
                  onClick={(e) => e.currentTarget.showPicker?.()}
                />
              </label>
              <Button variant="secondary" size="sm" onClick={() => setMonth((m) => addMonths(m, 1))} aria-label="Próximo mês">
                <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
          <div className="inline-flex rounded-xl bg-slate-100 p-1" role="group" aria-label="Período dos números">
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                aria-pressed={period === p.value}
                onClick={() => {
                  setPeriod(p.value);
                  if (p.value === 'month') setMonth(startOfMonth(new Date()));
                }}
                className={clsx(
                  'rounded-lg px-3 py-1.5 text-sm font-medium transition',
                  period === p.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <PendingApprovals onOpen={(appointment) => setModal({ mode: 'edit', appointment })} />

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard icon={CalendarDays} label={`Atendimentos ${suffix}`} value={value('appointments')} />
        <StatCard icon={CheckCircle2} label="Confirmados" value={value('confirmed')} />
        <StatCard icon={CalendarCheck} label="Já atendidos" value={value('completed')} />
        <StatCard icon={CalendarX2} label="Cancelados" value={value('canceled')} />
        <StatCard icon={History} label="Remarcados" value={value('rescheduled')} />
        <StatCard icon={UsersRound} label={period === 'all' ? 'Pacientes ativos' : `Pacientes ${suffix}`} value={value('patients')} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="font-semibold text-slate-900">Agenda de hoje</h2>
            <Link to="/agenda" className="text-sm font-medium text-brand-700 hover:underline">
              Ver agenda completa
            </Link>
          </div>
          {isLoading ? (
            <div className="grid place-items-center py-14">
              <Spinner className="size-6 text-brand-600" />
            </div>
          ) : appointments.length === 0 ? (
            <EmptyState icon={CalendarDays} title="Nenhum atendimento hoje" description="Os agendamentos do dia aparecerão aqui." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {appointments.map((appointment) => (
                <li key={appointment.id}>
                  <button
                    type="button"
                    onClick={() => setModal({ mode: 'edit', appointment })}
                    className="flex w-full items-center gap-4 px-5 py-3.5 text-left hover:bg-slate-50"
                  >
                    <span className="w-12 text-sm font-semibold tabular-nums text-slate-700">{format(new Date(appointment.startsAt), 'HH:mm')}</span>
                    <span className="h-9 w-1 rounded-full" style={{ backgroundColor: appointment.professional.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-800">{appointment.patient.name}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {appointment.professional.name}
                        {appointment.patient.phone && ` · ${formatPhone(appointment.patient.phone)}`}
                      </span>
                    </span>
                    {/* No celular, as etiquetas ficam uma embaixo da outra para caber na tela. */}
                    <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                      <PaymentBadge appointment={appointment} />
                      <Badge className={`min-w-24 justify-center ${STATUS_STYLE[appointment.status]}`}>{STATUS_LABEL[appointment.status]}</Badge>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900">
            <CalendarClock className="size-4 text-brand-600" /> Próximo atendimento
          </h2>
          {next ? (
            <div className="mt-5">
              <div className="flex items-center gap-3">
                <Avatar name={next.patient.name} color={next.professional.color} className="size-11" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">{next.patient.name}</p>
                  <p className="text-sm text-slate-500">com {next.professional.name}</p>
                </div>
              </div>
              <p className="mt-5 text-3xl font-semibold tabular-nums tracking-tight text-slate-900">{format(new Date(next.startsAt), 'HH:mm')}</p>
              <p className="text-sm text-slate-500">{formatPhone(next.patient.phone)}</p>
              {next.videoCall && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
                    <Video className="size-3.5" /> Videochamada
                  </p>
                  <VideoCallActions appointment={next} compact />
                </div>
              )}
            </div>
          ) : (
            <p className="mt-5 text-sm text-slate-500">Não há mais atendimentos previstos para hoje.</p>
          )}
        </Card>
      </div>

      <AppointmentFormModal state={modal} onClose={() => setModal({ mode: 'closed' })} />
    </>
  );
}

function StatCard({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: number | string }) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{label}</p>
        <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600">
          <Icon className="size-[18px]" />
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-slate-900">{value}</p>
    </Card>
  );
}

function capitalizeFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Pedidos feitos pelo site aguardando aprovação (some quando não há nenhum). */
function PendingApprovals({ onOpen }: { onOpen: (appointment: Appointment) => void }) {
  const { data = [] } = usePendingApprovals();
  if (data.length === 0) return null;
  return (
    <Card className="mb-6 border-violet-200">
      <div className="border-b border-violet-100 bg-violet-50 px-5 py-3">
        <h2 className="font-semibold text-violet-900">
          {data.length === 1 ? '1 pedido de agendamento aguardando aprovação' : `${data.length} pedidos de agendamento aguardando aprovação`}
        </h2>
        <p className="text-xs text-violet-800">Feitos pelo site. Sem resposta até 2 horas antes do horário, o pedido é cancelado sozinho.</p>
      </div>
      <ul className="divide-y divide-slate-100">
        {data.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
            <button type="button" onClick={() => onOpen(a)} className="min-w-0 flex-1 text-left">
              <p className="font-medium text-slate-900 hover:text-brand-700">{a.patient.name}</p>
              <p className="text-sm text-slate-500">
                {capitalizeFirst(format(new Date(a.startsAt), "EEEE, d 'de' MMMM 'às' HH:mm", { locale: ptBR }))} · {a.professional.name}
              </p>
            </button>
            <ApprovalActions appointment={a} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
