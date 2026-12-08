import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { addDays, addMonths, differenceInMinutes, format, startOfDay, startOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  ArrowRight,
  Banknote,
  CalendarCheck,
  CalendarDays,
  CalendarX2,
  Cake,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Globe,
  History,
  MapPin,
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
import { ApprovalActions } from '@/features/agenda/ApprovalActions';
import { AppointmentFormModal, type AppointmentModalState } from '@/features/agenda/AppointmentFormModal';
import { PaymentBadge } from '@/features/payments/PaymentActions';
import { api } from '@/lib/api';
import { formatMoney, METHOD_LABEL, STATUS_LABEL, STATUS_STYLE } from '@/lib/format';
import { LIVE, useAppointments, useDashboardActivity, useDashboardFinance, usePendingApprovals } from '@/lib/queries';
import type { ActivityItem, Appointment, AppointmentsSummary } from '@/types';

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

function capitalizeFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Ainda falta receber: tem valor, não foi pago e não é sessão de pacote. */

export function DashboardPage() {
  const { user, hasRole } = useAuth();
  const [modal, setModal] = useState<AppointmentModalState>({ mode: 'closed' });
  const seesFinance = hasRole('ADMIN', 'RECEPTIONIST');

  const today = useMemo(() => startOfDay(new Date()), []);
  const { data: appointments = [], isLoading } = useAppointments({ from: today.toISOString(), to: addDays(today, 1).toISOString() });
  const { data: pending = [] } = usePendingApprovals();

  // Números do período: hoje, um mês (navegável) ou desde sempre.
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
  // Recebido e a receber do mesmo período (só quem vê o financeiro).
  const { data: money } = useQuery({
    queryKey: ['appointments', 'money', range],
    queryFn: () => api.get<{ receivedCents: number; toReceiveCents: number }>('/dashboard/money', range),
    enabled: seesFinance,
    ...LIVE,
  });
  const monthLabel = capitalizeFirst(format(month, "MMMM 'de' yyyy", { locale: ptBR }));
  const suffix = period === 'day' ? 'hoje' : period === 'month' ? 'no mês' : 'no total';
  const value = (key: keyof AppointmentsSummary) => summary?.[key] ?? '—';

  const active = appointments.filter((a) => a.status !== 'CANCELED' && a.status !== 'NO_SHOW');
  const now = Date.now();
  const next = active.find((a) => new Date(a.endsAt).getTime() >= now && a.status !== 'COMPLETED' && a.status !== 'PENDING');

  const firstName = user?.name.split(' ')[0] ?? '';
  // "Quinta-feira, 3 de dezembro" (o CSS capitalize deixaria "Quinta-Feira, 3 De Dezembro").
  const dateLabel = capitalizeFirst(format(today, "EEEE, d 'de' MMMM", { locale: ptBR }));
  const story = [
    active.length ? `Você tem ${plural(active.length, 'atendimento', 'atendimentos')} hoje` : 'Nenhum atendimento marcado para hoje',
    pending.length ? `${plural(pending.length, 'pedido do site', 'pedidos do site')} esperando aprovação` : null,
  ]
    .filter(Boolean)
    .join(' e ');

  return (
    <>
      <section className="hero relative mb-6 flex flex-wrap items-center gap-6 overflow-hidden rounded-3xl px-6 py-6 sm:px-7">
        <div className="relative z-10 min-w-[16rem] flex-1">
          <p className="text-[13px] font-medium opacity-80">{dateLabel}</p>
          <h1 className="mt-1 text-[26px] leading-tight sm:text-[28px]">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1.5 max-w-xl text-sm opacity-85">{story}.</p>
        </div>
        <div className="relative z-10 hidden flex-wrap gap-2.5 md:flex">
          <HeroChip value={String(active.length)} label="Atendimentos hoje" />
          <HeroChip value={next ? format(new Date(next.startsAt), 'HH:mm') : '—'} label="Próximo horário" />
          {seesFinance && (
            <>
              <HeroChip value={money ? formatMoney(money.toReceiveCents) : '—'} label={`A receber ${suffix}`} />
              <HeroChip value={money ? formatMoney(money.receivedCents) : '—'} label={`Recebido ${suffix}`} />
              <HeroChip value={money ? formatMoney(money.toReceiveCents + money.receivedCents) : '—'} label={period === 'all' ? 'Total geral' : `Total ${suffix}`} />
            </>
          )}
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[17px] text-slate-900">Números do período</h2>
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
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1" role="group" aria-label="Período dos números">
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
                  'rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition',
                  period === p.value ? 'bg-brand-50 text-brand-700' : 'text-slate-500 hover:text-slate-900',
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard icon={CalendarDays} tone="text-brand-600 bg-brand-50" label={`Atendimentos ${suffix}`} value={value('appointments')} />
        <StatCard icon={CheckCircle2} tone="text-emerald-600 bg-emerald-50" label="Confirmados" value={value('confirmed')} />
        <StatCard icon={CalendarCheck} tone="text-cyan-600 bg-cyan-50" label="Já atendidos" value={value('completed')} />
        <StatCard icon={CalendarX2} tone="text-rose-600 bg-rose-50" label="Cancelados" value={value('canceled')} />
        <StatCard icon={History} tone="text-amber-600 bg-amber-50" label="Remarcados" value={value('rescheduled')} />
        <StatCard
          icon={UsersRound}
          tone="text-violet-600 bg-violet-50"
          label={period === 'all' ? 'Pacientes ativos' : `Pacientes ${suffix}`}
          value={value('patients')}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Card className="min-w-0 self-start">
          <div className="flex items-center gap-3 px-5 pb-3 pt-5">
            <div className="min-w-0 flex-1">
              <h2 className="text-[15.5px] text-slate-900">Agenda de hoje</h2>
              {active.length > 0 && (
                <p className="text-xs text-slate-400">
                  {plural(active.length, 'atendimento', 'atendimentos')} · {format(new Date(active[0].startsAt), 'HH:mm')} às{' '}
                  {format(new Date(active[active.length - 1].endsAt), 'HH:mm')}
                </p>
              )}
            </div>
            <Link to="/agenda" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-600 hover:underline">
              Abrir agenda <ArrowRight className="size-3.5" />
            </Link>
          </div>
          {isLoading ? (
            <div className="grid place-items-center py-14">
              <Spinner className="size-6 text-brand-600" />
            </div>
          ) : appointments.length === 0 ? (
            <EmptyState icon={CalendarDays} title="Nenhum atendimento hoje" description="Os agendamentos do dia aparecerão aqui." />
          ) : (
            <ul className="space-y-0.5 px-3 pb-3">
              {appointments.map((a) => (
                <AgendaRow key={a.id} appointment={a} highlight={a.id === next?.id} onOpen={() => setModal({ mode: 'edit', appointment: a })} />
              ))}
            </ul>
          )}
        </Card>

        <div className="flex min-w-0 flex-col gap-5">
          <PendingApprovals items={pending} onOpen={(appointment) => setModal({ mode: 'edit', appointment })} />
          <ActivityCard />
          {seesFinance && <FinanceCard />}
        </div>
      </div>

      <AppointmentFormModal state={modal} onClose={() => setModal({ mode: 'closed' })} />
    </>
  );
}

function HeroChip({ value, label }: { value: string; label: string }) {
  return (
    <div className="hero-chip min-w-[118px] rounded-xl px-4 py-3">
      <p className="text-[22px] font-bold tabular-nums tracking-tight">{value}</p>
      <p className="text-[11.5px] opacity-80">{label}</p>
    </div>
  );
}

function StatCard({ icon: Icon, tone, label, value }: { icon: LucideIcon; tone: string; label: string; value: number | string }) {
  return (
    <Card className="ui-card-hover p-4">
      <span className={clsx('mb-3.5 grid size-9 place-items-center rounded-xl', tone)}>
        <Icon className="size-[17px]" />
      </span>
      <p className="text-[25px] font-bold tabular-nums leading-none tracking-tight text-slate-900">{value}</p>
      <p className="mt-1.5 text-[12.5px] font-medium text-slate-500">{label}</p>
    </Card>
  );
}

function AgendaRow({ appointment: a, highlight, onOpen }: { appointment: Appointment; highlight: boolean; onOpen: () => void }) {
  const start = new Date(a.startsAt);
  const minutes = differenceInMinutes(new Date(a.endsAt), start);
  const happening = highlight && start.getTime() <= Date.now();
  const duration = minutes % 60 === 0 ? (minutes === 60 ? '1 hora' : `${minutes / 60} horas`) : `${minutes} min`;
  return (
    <li className={clsx('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-2.5 py-2.5 transition-colors', highlight ? 'bg-brand-50' : 'hover:bg-slate-50')}>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3.5 text-left">
        <span className="w-12 shrink-0">
          <span className={clsx('block text-[13.5px] font-bold tabular-nums', highlight ? 'text-brand-700' : 'text-slate-900')}>{format(start, 'HH:mm')}</span>
          <span className="block text-[11px] font-medium text-slate-400">{happening ? 'agora' : duration}</span>
        </span>
        <span className="h-10 w-1 shrink-0 rounded-full" style={{ backgroundColor: a.professional.color }} />
        <Avatar name={a.patient.name} color={a.professional.color} className="size-9" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold text-slate-900">{a.patient.name}</span>
          <span className="flex items-center gap-1.5 truncate text-xs text-slate-500">
            {a.videoCall ? <Video className="size-3.5 shrink-0" /> : a.source === 'ONLINE' ? <Globe className="size-3.5 shrink-0" /> : <MapPin className="size-3.5 shrink-0" />}
            <span className="truncate">
              {a.videoCall ? 'Online' : 'Presencial'}
              {a.source === 'ONLINE' && ' · marcado pela internet'} · {a.professional.name}
            </span>
          </span>
        </span>
      </button>
      <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
        {highlight && a.videoCall && a.meetingUrl ? (
          <a
            href={a.meetingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white"
          >
            <Video className="size-3.5" /> Entrar na sala
          </a>
        ) : (
          <>
            <PaymentBadge appointment={a} />
            <Badge className={`min-w-24 justify-center ${STATUS_STYLE[a.status]}`}>{STATUS_LABEL[a.status]}</Badge>
          </>
        )}
      </span>
    </li>
  );
}

/** Pedidos feitos pelo site aguardando aprovação (some quando não há nenhum). */
function PendingApprovals({ items, onOpen }: { items: Appointment[]; onOpen: (appointment: Appointment) => void }) {
  if (items.length === 0) return null;
  return (
    <Card>
      <div className="flex items-start gap-3 px-5 pb-3 pt-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15.5px] text-slate-900">Pedidos do site</h2>
          <p className="text-xs text-slate-400">Sem resposta até 2 horas antes, o pedido é cancelado sozinho.</p>
        </div>
        <Badge className="bg-violet-100 text-violet-700">{plural(items.length, 'novo', 'novos')}</Badge>
      </div>
      <ul className="space-y-2.5 px-4 pb-4">
        {items.map((a) => (
          <li key={a.id} className="rounded-xl border border-dashed border-violet-300 bg-violet-50/70 p-3">
            <button type="button" onClick={() => onOpen(a)} className="block w-full text-left">
              <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="text-[13px] font-semibold text-slate-900 hover:text-brand-700">{a.patient.name}</span>
                <span className="text-xs text-slate-500">{format(new Date(a.startsAt), "EEE, d/MM 'às' HH:mm", { locale: ptBR })}</span>
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">{a.professional.name}</span>
            </button>
            <div className="mt-2.5">
              <ApprovalActions appointment={a} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const ACTIVITY_STYLE: Record<ActivityItem['kind'], { icon: LucideIcon; tone: string }> = {
  FORM_ANSWERED: { icon: ClipboardList, tone: 'text-violet-600 bg-violet-50' },
  PAYMENT_PAID: { icon: Banknote, tone: 'text-emerald-600 bg-emerald-50' },
  BIRTHDAY: { icon: Cake, tone: 'text-amber-600 bg-amber-50' },
};

function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return format(new Date(iso), "d/MM 'às' HH:mm");
}

/** Questionários respondidos, pagamentos aprovados e aniversários de hoje e amanhã. */
function ActivityCard() {
  const { data = [], isLoading } = useDashboardActivity();
  return (
    <Card>
      <div className="px-5 pb-2 pt-5">
        <h2 className="text-[15.5px] text-slate-900">Acontecendo agora</h2>
        <p className="text-xs text-slate-400">Últimos 3 dias</p>
      </div>
      {isLoading ? (
        <Spinner className="mx-auto my-6 size-5 text-brand-600" />
      ) : data.length === 0 ? (
        <p className="px-5 pb-5 pt-1 text-sm text-slate-500">Nada de novo por enquanto. Questionários respondidos, pagamentos e aniversários aparecem aqui.</p>
      ) : (
        <ul className="px-2 pb-3">
          {data.map((item) => {
            const { icon: Icon, tone } = ACTIVITY_STYLE[item.kind];
            const body =
              item.kind === 'FORM_ANSWERED'
                ? { title: 'Questionário respondido', text: `${item.patientName} · ${item.title} · ${ago(item.at)}` }
                : item.kind === 'PAYMENT_PAID'
                  ? { title: 'Pagamento aprovado', text: `${item.patientName ?? 'Paciente'}${item.method ? ` · ${METHOD_LABEL[item.method]}` : ''} · ${ago(item.at)}` }
                  : { title: item.when === 'TODAY' ? 'Aniversário hoje' : 'Aniversário amanhã', text: item.patientName };
            const content = (
              <>
                <span className={clsx('grid size-9 shrink-0 place-items-center rounded-xl', tone)}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-slate-900">{body.title}</span>
                  <span className="block truncate text-xs text-slate-500">{body.text}</span>
                </span>
                {item.kind === 'PAYMENT_PAID' && <span className="text-[13px] font-bold text-emerald-600">{formatMoney(item.cents)}</span>}
              </>
            );
            const key = `${item.kind}-${item.patientId}-${item.at}`;
            return (
              <li key={key}>
                {item.patientId ? (
                  <Link to={`/pacientes/${item.patientId}`} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-slate-50">
                    {content}
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 px-3 py-2.5">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Recebido no mês (com os últimos 6 meses) e o que ainda falta receber dos atendimentos do mês. */
function FinanceCard() {
  const { data } = useDashboardFinance(true);
  if (!data) return null;
  const max = Math.max(1, ...data.months.map((m) => m.incomeCents));
  const monthName = (ym: string) => capitalizeFirst(format(new Date(`${ym}-15T12:00:00`), 'MMM', { locale: ptBR }).replace('.', ''));
  return (
    <Card>
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div>
          <h2 className="text-[15.5px] text-slate-900">Recebido no mês</h2>
          <p className="text-xs text-slate-400">{capitalizeFirst(format(new Date(), "MMMM 'de' yyyy", { locale: ptBR }))}</p>
        </div>
        <Link to="/financeiro" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand-600 hover:underline">
          Financeiro <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="flex gap-6 px-5">
        <div>
          <p className="text-[21px] font-bold tabular-nums tracking-tight text-slate-900">{formatMoney(data.receivedCents)}</p>
          <p className="text-[11.5px] text-slate-500">Recebido</p>
        </div>
        <div>
          <p className="text-[21px] font-bold tabular-nums tracking-tight text-slate-400">{formatMoney(data.toReceiveCents)}</p>
          <p className="text-[11.5px] text-slate-500">A receber</p>
        </div>
      </div>
      <div className="flex h-32 items-end gap-2.5 px-5 pb-5 pt-4" role="img" aria-label="Recebido nos últimos 6 meses">
        {data.months.map((m, i) => {
          const last = i === data.months.length - 1;
          return (
            <div key={m.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${monthName(m.month)}: ${formatMoney(m.incomeCents)}`}>
              <div
                className={clsx('w-full rounded-t-md rounded-b-sm', last ? 'btn-primary' : 'bg-brand-100')}
                style={{ height: `${Math.max(4, (m.incomeCents / max) * 100)}%`, boxShadow: 'none' }}
              />
              <span className="text-[11px] font-semibold text-slate-400">{monthName(m.month)}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
