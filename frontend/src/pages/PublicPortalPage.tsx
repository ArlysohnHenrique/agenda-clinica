import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ArrowLeft, CalendarClock, ClipboardList, CreditCard, Sparkles, Video, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { addDays, dayLabel, todayIn } from '@/features/booking/days';
import { api, ApiError } from '@/lib/api';
import { formatMoney, STATUS_LABEL, STATUS_STYLE } from '@/lib/format';
import type { PortalPaymentState, PortalView } from '@/types';
import { Shell } from './PublicBookingPage';

type Session = PortalView['sessions'][number];

const DAYS_SHOWN = 30;

const PAYMENT_LABEL: Record<PortalPaymentState, { text: string; className: string } | null> = {
  PAID: { text: 'Pago', className: 'bg-emerald-100 text-emerald-800' },
  PACKAGE: { text: 'No pacote', className: 'bg-sky-100 text-sky-800' },
  MONTHLY: { text: 'Na mensalidade', className: 'bg-sky-100 text-sky-800' },
  DUE: { text: 'A pagar', className: 'bg-amber-100 text-amber-800' },
  NONE: null,
};

const errorText = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

/**
 * Página do link pessoal do paciente (/paciente/<token>): próximas sessões, remarcar ou cancelar até 24 h antes,
 * pagar, formulários em aberto e horários da lista de espera.
 */
export function PublicPortalPage() {
  const { token = '' } = useParams();
  const base = `/public/portal/${encodeURIComponent(token)}`;
  const queryKey = ['public', 'portal', token];
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey, queryFn: () => api.get<PortalView>(base), retry: false });
  const [rescheduling, setRescheduling] = useState<Session | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey });

  const cancel = useMutation({
    mutationFn: (id: string) => api.post(`${base}/appointments/${id}/cancel`),
    onSuccess: () => {
      toast.success('Sessão cancelada');
      refresh();
    },
    onError: (e) => toast.error(errorText(e, 'Não foi possível cancelar')),
  });
  const pay = useMutation({
    mutationFn: (id: string) => api.post<{ url: string }>(`${base}/appointments/${id}/pay`),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (e) => toast.error(errorText(e, 'Não foi possível abrir o pagamento')),
  });
  const claim = useMutation({
    mutationFn: (offerId: string) => api.post(`${base}/offers/${offerId}/claim`),
    onSuccess: () => {
      toast.success('Horário marcado!', { description: 'Você recebe a confirmação pelo WhatsApp.' });
      refresh();
    },
    onError: (e) => {
      toast.error(errorText(e, 'Não foi possível marcar este horário'));
      refresh();
    },
  });

  const view = query.data;
  const fmt = useMemo(
    () =>
      view
        ? {
            full: new Intl.DateTimeFormat('pt-BR', { timeZone: view.timezone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }),
            time: new Intl.DateTimeFormat('pt-BR', { timeZone: view.timezone, hour: '2-digit', minute: '2-digit' }),
          }
        : null,
    [view],
  );

  if (query.isLoading) {
    return (
      <Shell>
        <Spinner className="mx-auto size-6 text-brand-600" />
      </Shell>
    );
  }
  if (!view || !fmt) {
    return (
      <Shell>
        <p className="text-center text-slate-600">Link não encontrado ou desativado. Peça um link novo à clínica.</p>
      </Shell>
    );
  }

  if (rescheduling) {
    return (
      <Shell title={view.clinicName}>
        <Reschedule
          base={base}
          view={view}
          session={rescheduling}
          fullFmt={fmt.full}
          timeFmt={fmt.time}
          onBack={() => setRescheduling(null)}
          onDone={() => {
            setRescheduling(null);
            refresh();
          }}
        />
      </Shell>
    );
  }

  return (
    <Shell title={view.clinicName} subtitle={`Olá, ${view.patientFirstName}!`}>
      <div className="space-y-6">
        {view.offers.length > 0 && (
          <section>
            <h2 className="mb-2 flex items-center gap-2 font-semibold text-slate-900">
              <Sparkles className="size-4 text-brand-600" /> Horários que abriram
            </h2>
            <p className="mb-3 text-sm text-slate-500">Você está na lista de espera. Quem marcar primeiro fica com o horário.</p>
            <ul className="space-y-2">
              {view.offers.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 p-3">
                  <div className="text-sm">
                    <p className="font-medium text-slate-900 first-letter:uppercase">{fmt.full.format(new Date(o.startsAt))}</p>
                    <p className="text-slate-600">com {o.professionalName}</p>
                  </div>
                  <Button size="sm" loading={claim.isPending && claim.variables === o.id} disabled={claim.isPending} onClick={() => claim.mutate(o.id)}>
                    Quero este horário
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900">
            <CalendarClock className="size-4 text-brand-600" /> Próximas sessões
          </h2>
          {view.sessions.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">Nenhuma sessão marcada.</p>
          ) : (
            <ul className="space-y-3">
              {view.sessions.map((s) => {
                const payment = PAYMENT_LABEL[s.payment];
                return (
                  <li key={s.id} className="rounded-xl border border-slate-200 p-4">
                    <p className="font-medium text-slate-900 first-letter:uppercase">{fmt.full.format(new Date(s.startsAt))}</p>
                    <p className="text-sm text-slate-600">
                      com {s.professionalName}
                      {s.videoCall && ' · online'}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge className={STATUS_STYLE[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                      {payment && (
                        <Badge className={payment.className}>
                          {payment.text}
                          {s.payment === 'DUE' && s.priceCents ? ` · ${formatMoney(s.priceCents)}` : ''}
                        </Badge>
                      )}
                    </div>
                    {s.status === 'PENDING' && (
                      <p className="mt-2 text-xs text-violet-800">Aguardando o profissional aprovar. Você recebe a resposta pelo WhatsApp.</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {s.meetingUrl && (
                        <a
                          href={s.meetingUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-9 items-center gap-2 rounded-xl bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700"
                        >
                          <Video className="size-4" /> Entrar na sala
                        </a>
                      )}
                      {s.payment === 'DUE' && (
                        <Button size="sm" loading={pay.isPending && pay.variables === s.id} disabled={pay.isPending} onClick={() => pay.mutate(s.id)}>
                          <CreditCard className="size-4" /> Pagar
                        </Button>
                      )}
                      {s.canChange && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => setRescheduling(s)}>
                            <CalendarClock className="size-4" /> Remarcar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={cancel.isPending && cancel.variables === s.id}
                            disabled={cancel.isPending}
                            onClick={() => window.confirm('Cancelar esta sessão? O horário fica livre para outra pessoa.') && cancel.mutate(s.id)}
                          >
                            <X className="size-4" /> Cancelar
                          </Button>
                        </>
                      )}
                    </div>
                    {!s.canChange && (
                      <p className="mt-2 text-xs text-slate-500">
                        Faltam menos de {view.changeDeadlineHours} horas: para remarcar ou cancelar, fale com a clínica.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {(view.charges.length > 0 || view.forms.length > 0) && (
          <section>
            <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900">
              <ClipboardList className="size-4 text-brand-600" /> Pendências
            </h2>
            <ul className="space-y-2">
              {view.charges.map((c) => (
                <li key={c.url}>
                  <a href={c.url} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm hover:border-brand-500">
                    <span className="text-slate-800">{c.title}</span>
                    <span className="shrink-0 font-medium text-amber-700">{formatMoney(c.baseCents)} · Pagar</span>
                  </a>
                </li>
              ))}
              {view.forms.map((f) => (
                <li key={f.url}>
                  <a href={f.url} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm hover:border-brand-500">
                    <span className="text-slate-800">{f.title}</span>
                    <span className="shrink-0 font-medium text-brand-700">Responder</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-center text-xs text-slate-400">Este link é só seu. Não compartilhe.</p>
      </div>
    </Shell>
  );
}

function Reschedule({
  base,
  view,
  session,
  fullFmt,
  timeFmt,
  onBack,
  onDone,
}: {
  base: string;
  view: PortalView;
  session: Session;
  fullFmt: Intl.DateTimeFormat;
  timeFmt: Intl.DateTimeFormat;
  onBack: () => void;
  onDone: () => void;
}) {
  const days = useMemo(() => {
    const today = todayIn(view.timezone);
    return Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(today, i));
  }, [view.timezone]);
  const [date, setDate] = useState('');
  const slots = useQuery({
    queryKey: ['public', 'portal', base, 'slots', session.id, date],
    queryFn: () => api.get<string[]>(`${base}/appointments/${session.id}/slots`, { date }),
    enabled: !!date,
  });
  const move = useMutation({
    mutationFn: (startsAt: string) => api.post(`${base}/appointments/${session.id}/reschedule`, { startsAt }),
    onSuccess: () => {
      toast.success('Sessão remarcada');
      onDone();
    },
    onError: (e) => {
      toast.error(errorText(e, 'Não foi possível remarcar'));
      void slots.refetch();
    },
  });

  return (
    <section>
      <div className="mb-4 flex items-start gap-2">
        <button type="button" onClick={onBack} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Voltar">
          <ArrowLeft className="size-4" />
        </button>
        <div>
          <h2 className="font-semibold text-slate-900">Remarcar sessão</h2>
          <p className="text-sm text-slate-500 first-letter:uppercase">
            {fullFmt.format(new Date(session.startsAt))} com {session.professionalName}
          </p>
        </div>
      </div>
      <p className="mb-2 text-sm font-medium text-slate-700">Escolha o novo dia</p>
      <div className="-mx-1 mb-5 flex snap-x gap-2 overflow-x-auto px-1 pb-2">
        {days.map((d) => {
          const l = dayLabel(d);
          return (
            <button
              key={d}
              type="button"
              onClick={() => setDate(d)}
              className={clsx(
                'w-16 shrink-0 snap-start rounded-xl border py-2 text-center transition',
                d === date ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-700 hover:border-brand-500',
              )}
            >
              <span className="block text-xs capitalize opacity-80">{l.weekday}</span>
              <span className="block text-lg font-semibold">{l.day}</span>
              <span className="block text-xs opacity-80">{l.month}</span>
            </button>
          );
        })}
      </div>
      {!date ? null : slots.isLoading ? (
        <Spinner className="mx-auto size-5 text-brand-600" />
      ) : slots.data && slots.data.length > 0 ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {slots.data.map((s) => (
            <button
              key={s}
              type="button"
              disabled={move.isPending}
              onClick={() => window.confirm(`Remarcar para ${fullFmt.format(new Date(s))}?`) && move.mutate(s)}
              className="rounded-xl border border-slate-200 py-2.5 text-sm font-medium text-slate-800 transition hover:border-brand-500 hover:bg-brand-50 disabled:opacity-50"
            >
              {timeFmt.format(new Date(s))}
            </button>
          ))}
        </div>
      ) : (
        <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">Nenhum horário livre neste dia. Escolha outra data.</p>
      )}
    </section>
  );
}
