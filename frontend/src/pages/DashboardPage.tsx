import { addDays, format, startOfDay } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { CalendarCheck, CalendarClock, CalendarDays, CheckCircle2, UsersRound, Video, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Avatar, Badge, Card, EmptyState } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { AppointmentFormModal, type AppointmentModalState } from '@/features/agenda/AppointmentFormModal';
import { VideoCallActions } from '@/features/agenda/VideoCallActions';
import { formatPhone, STATUS_LABEL, STATUS_STYLE } from '@/lib/format';
import { PaymentBadge } from '@/features/payments/PaymentActions';
import { useAppointments, usePatients } from '@/lib/queries';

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
  const { data: patients } = usePatients({ q: '', page: 1, archived: false });

  const active = appointments.filter((a) => a.status !== 'CANCELED' && a.status !== 'NO_SHOW');
  const now = Date.now();
  const next = active.find((a) => new Date(a.startsAt).getTime() >= now && a.status !== 'COMPLETED');

  const firstName = user?.name.split(' ')[0] ?? '';
  // "Quinta-feira, 3 de dezembro" (o CSS capitalize deixaria "Quinta-Feira, 3 De Dezembro").
  const dateLabel = capitalizeFirst(format(today, "EEEE, d 'de' MMMM", { locale: ptBR }));

  return (
    <>
      <div className="mb-8">
        <p className="text-sm text-slate-500">{dateLabel}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          {greeting()}, {firstName}
        </h1>
      </div>

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={CalendarDays} label="Atendimentos hoje" value={active.length} />
        <StatCard icon={CheckCircle2} label="Confirmados" value={active.filter((a) => a.status === 'CONFIRMED').length} />
        <StatCard icon={CalendarCheck} label="Já atendidos" value={active.filter((a) => a.status === 'COMPLETED').length} />
        <StatCard icon={UsersRound} label="Pacientes ativos" value={patients?.total ?? '—'} />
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
