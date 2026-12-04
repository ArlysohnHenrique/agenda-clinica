import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ArrowLeft, CalendarCheck, Clock, CreditCard, MessageCircle, Stethoscope } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input } from '@/components/ui/Field';
import { Spinner } from '@/components/ui/Spinner';
import { addDays, dayLabel, todayIn } from '@/features/booking/days';
import { buildBookingNotice, saveBookingNotice, type BookingNotice } from '@/features/booking/notice';
import { api, ApiError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { isValidCpf } from '@/lib/validation';
import type { BookingConfirmation, DurationOption, PublicClinic } from '@/types';

const DAYS_SHOWN = 21;

const durationLabel = (minutes: number) => (minutes === 60 ? '1 hora' : `${minutes} minutos`);

const schema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome completo').max(120),
  cpf: z.string().trim().refine(isValidCpf, 'CPF inválido'),
  phone: z
    .string()
    .trim()
    .refine((v) => /^\d{10,11}$/.test(v.replace(/\D/g, '')), 'Informe o celular com DDD'),
  email: z.string().trim().refine((v) => v === '' || z.string().email().safeParse(v).success, 'E-mail inválido'),
  consent: z.literal(true, { errorMap: () => ({ message: 'É preciso aceitar para agendar' }) }),
  whatsappOptIn: z.boolean(),
  website: z.string(),
});
type FormData = z.infer<typeof schema>;

interface Confirmation extends BookingConfirmation {
  notice: BookingNotice | null;
}

/** Tempo para o paciente ler a confirmação antes de ir ao WhatsApp. */
const WHATSAPP_DELAY_MS = 2500;

/** Página pública: o paciente escolhe profissional, dia e horário, e informa os dados. */
export function PublicBookingPage() {
  const { slug = '' } = useParams();
  const clinicQuery = useQuery({
    queryKey: ['public', slug],
    queryFn: () => api.get<PublicClinic>(`/public/booking/${encodeURIComponent(slug)}`),
    retry: false,
  });
  const clinic = clinicQuery.data;
  const [professionalId, setProfessionalId] = useState('');
  // Duração escolhida (30 ou 60 min), quando o profissional tem valores definidos.
  const [minutes, setMinutes] = useState<DurationOption['minutes'] | null>(null);
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState('');
  const [done, setDone] = useState<Confirmation | null>(null);
  const navigate = useNavigate();

  // Agendou sem pagar agora: mostra a confirmação e leva ao WhatsApp do profissional.
  const laterLink = done?.notice?.later;
  useEffect(() => {
    if (!laterLink) return;
    const timer = window.setTimeout(() => window.location.assign(laterLink), WHATSAPP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [laterLink]);

  const days = useMemo(() => {
    if (!clinic) return [];
    const today = todayIn(clinic.timezone);
    return Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(today, i));
  }, [clinic]);

  const professional = clinic?.professionals.find((p) => p.id === professionalId);
  const durations = professional?.durations ?? [];
  const option = durations.find((d) => d.minutes === minutes) ?? null;
  const slotsQuery = useQuery({
    queryKey: ['public', slug, 'slots', professionalId, date, option?.minutes ?? null],
    queryFn: () =>
      api.get<string[]>(`/public/booking/${encodeURIComponent(slug)}/slots`, { professionalId, date, ...(option && { minutes: String(option.minutes) }) }),
    enabled: !!professionalId && !!date && (durations.length === 0 || !!option),
  });

  const timeFmt = clinic ? new Intl.DateTimeFormat('pt-BR', { timeZone: clinic.timezone, hour: '2-digit', minute: '2-digit' }) : null;
  const fullFmt = clinic
    ? new Intl.DateTimeFormat('pt-BR', { timeZone: clinic.timezone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    : null;

  if (clinicQuery.isLoading) return <Shell><Spinner className="mx-auto size-6 text-brand-600" /></Shell>;
  if (!clinic) {
    return (
      <Shell>
        <p className="text-center text-slate-600">Página de agendamento não encontrada ou desativada.</p>
      </Shell>
    );
  }

  if (done && fullFmt) {
    return (
      <Shell title={clinic.name}>
        <div className="text-center">
          <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-emerald-100 text-emerald-700">
            <CalendarCheck className="size-7" />
          </div>
          <h2 className="text-xl font-semibold text-slate-900">{done.pendingApproval ? 'Pedido enviado: aguardando aprovação' : 'Agendamento confirmado'}</h2>
          <p className="mt-2 text-slate-600">
            {fullFmt.format(new Date(done.startsAt))}
            {done.professionalName && <> com {done.professionalName}</>}.
          </p>
          {done.pendingApproval && (
            <p className="mt-3 rounded-xl bg-violet-50 p-3 text-sm text-violet-800">
              O horário fica reservado para você. Assim que {done.professionalName ?? 'o profissional'} aprovar, você recebe a confirmação pelo WhatsApp
              {done.priceCents ? ', com o link para pagar' : ''}.
            </p>
          )}
          {done.priceCents && !done.pendingApproval ? <p className="mt-2 text-sm text-amber-700">Valor de {formatMoney(done.priceCents)} a pagar.</p> : null}
          {done.notice && (
            <div className="mt-6 space-y-2">
              <p className="text-sm text-slate-600">Abrindo o WhatsApp para você avisar {done.professionalName}…</p>
              <a
                href={done.notice.later}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700"
              >
                <MessageCircle className="size-4" /> Avisar pelo WhatsApp
              </a>
            </div>
          )}
          <p className="mt-4 text-sm text-slate-500">
            {done.pendingApproval ? 'Se não houver resposta até 2 horas antes, o pedido é cancelado automaticamente.' : 'Se precisar remarcar ou cancelar, entre em contato com a clínica.'}
          </p>
        </div>
      </Shell>
    );
  }

  // Com a escolha de duração, os passos seguintes andam um número.
  const offset = durations.length > 1 ? 1 : 0;
  const summary = professional ? [professional.name, option && `${durationLabel(option.minutes)} · ${formatMoney(option.priceCents)}`].filter(Boolean).join(' · ') : '';

  return (
    <Shell title={clinic.name} subtitle="Agende seu atendimento em poucos passos.">
      {!professional ? (
        <Step title="1. Escolha o profissional">
          {clinic.professionals.length === 0 ? (
            <p className="text-sm text-slate-500">No momento não há horários disponíveis para agendamento online.</p>
          ) : (
            <div className="grid gap-2">
              {clinic.professionals.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setProfessionalId(p.id);
                    // Uma duração só: já vem escolhida.
                    setMinutes(p.durations.length === 1 ? p.durations[0].minutes : null);
                    setDate(days[0] ?? '');
                    setSlot('');
                  }}
                  className="rounded-xl border border-slate-200 p-4 text-left transition hover:border-brand-500 hover:bg-brand-50"
                >
                  <p className="font-medium text-slate-900">{p.name}</p>
                  {p.specialty && <p className="text-sm text-slate-500">{p.specialty}</p>}
                  {p.durations.length > 0 && (
                    <p className="mt-1 text-sm font-medium text-slate-700">{p.durations.map((d) => `${durationLabel(d.minutes)}: ${formatMoney(d.priceCents)}`).join(' · ')}</p>
                  )}
                </button>
              ))}
            </div>
          )}
        </Step>
      ) : durations.length > 1 && !option ? (
        <Step title="2. Escolha a duração do atendimento" back={() => setProfessionalId('')} detail={professional.name}>
          <div className="grid gap-2 sm:grid-cols-2">
            {durations.map((d) => (
              <button
                key={d.minutes}
                type="button"
                onClick={() => {
                  setMinutes(d.minutes);
                  setSlot('');
                }}
                className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 text-left transition hover:border-brand-500 hover:bg-brand-50"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                  <Clock className="size-5" />
                </span>
                <span>
                  <span className="block font-medium text-slate-900">{durationLabel(d.minutes)}</span>
                  <span className="block text-sm text-slate-600">{formatMoney(d.priceCents)}</span>
                </span>
              </button>
            ))}
          </div>
        </Step>
      ) : !slot ? (
        <Step
          title={`${2 + offset}. Escolha o dia e o horário`}
          back={() => {
            if (offset) setMinutes(null);
            else {
              setProfessionalId('');
              setDate('');
            }
          }}
          detail={summary}
        >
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
          {slotsQuery.isLoading ? (
            <Spinner className="mx-auto size-5 text-brand-600" />
          ) : slotsQuery.data && slotsQuery.data.length > 0 && timeFmt ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {slotsQuery.data.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSlot(s)}
                  className="h-11 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 transition hover:border-brand-500 hover:bg-brand-50"
                >
                  {timeFmt.format(new Date(s))}
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">Nenhum horário livre neste dia. Escolha outra data.</p>
          )}
        </Step>
      ) : (
        <Step title={`${3 + offset}. Seus dados`} back={() => setSlot('')} detail={`${summary} · ${fullFmt?.format(new Date(slot))}`}>
          <BookingForm
            slug={slug}
            professionalId={professionalId}
            startsAt={slot}
            minutes={option?.minutes ?? null}
            // Pagamento na hora só com valor definido e o Mercado Pago da clínica conectado.
            // Com aprovação, o pagamento só vem depois que o profissional aceitar.
            payablePrice={clinic.acceptsPayments && !professional?.needsApproval ? (option?.priceCents ?? null) : null}
            needsApproval={!!professional?.needsApproval}
            onBooked={(result, patientName) => {
              const notice = buildBookingNotice({
                phone: result.professionalWhatsapp,
                professionalName: result.professionalName,
                patientName,
                when: `${fullFmt?.format(new Date(result.startsAt)) ?? ''}${option ? ` (${durationLabel(option.minutes)})` : ''}`,
              });
              if (result.paymentToken) {
                // Vai pagar: o aviso pelo WhatsApp acontece na volta do pagamento.
                if (notice) saveBookingNotice(result.paymentToken, notice);
                navigate(`/pagar/${result.paymentToken}`);
              } else setDone({ ...result, notice });
            }}
            onSlotTaken={() => {
              setSlot('');
              void slotsQuery.refetch();
            }}
          />
        </Step>
      )}
    </Shell>
  );
}

function BookingForm({
  slug,
  professionalId,
  startsAt,
  minutes,
  payablePrice,
  needsApproval,
  onBooked,
  onSlotTaken,
}: {
  slug: string;
  professionalId: string;
  startsAt: string;
  minutes: number | null;
  payablePrice: number | null;
  needsApproval: boolean;
  onBooked: (c: BookingConfirmation, patientName: string) => void;
  onSlotTaken: () => void;
}) {
  const [error, setError] = useState('');
  // Dados válidos aguardando a escolha: pagar agora ou só agendar.
  const [askPayment, setAskPayment] = useState<FormData | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', cpf: '', phone: '', email: '', whatsappOptIn: true, website: '' },
  });

  const mutation = useMutation({
    mutationFn: ({ data, payNow }: { data: FormData; payNow: boolean }) =>
      api.post<BookingConfirmation>(`/public/booking/${encodeURIComponent(slug)}/appointments`, { ...data, professionalId, startsAt, payNow, ...(minutes && { minutes }) }),
    onSuccess: (result, { data }) => onBooked(result, data.name),
    onError: (e) => {
      setAskPayment(null);
      if (e instanceof ApiError && e.status === 409) {
        setError(e.message);
        onSlotTaken();
      } else setError(e instanceof ApiError ? e.message : 'Não foi possível agendar. Tente novamente.');
    },
  });

  if (askPayment && payablePrice) {
    const choose = (payNow: boolean) => mutation.mutate({ data: askPayment, payNow });
    return (
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-4 text-center">
          <p className="text-sm text-slate-600">Valor da sessão</p>
          <p className="text-2xl font-semibold text-slate-900">{formatMoney(payablePrice)}</p>
        </div>
        <p className="text-center font-medium text-slate-900">Deseja pagar agora?</p>
        <Button className="w-full" loading={mutation.isPending && mutation.variables?.payNow} disabled={mutation.isPending} onClick={() => choose(true)}>
          <CreditCard className="size-4" /> Pagar agora (PIX ou cartão)
        </Button>
        <Button variant="secondary" className="w-full" loading={mutation.isPending && !mutation.variables?.payNow} disabled={mutation.isPending} onClick={() => choose(false)}>
          Só agendar (pagar depois)
        </Button>
        <button type="button" className="w-full text-sm text-slate-500 hover:underline" disabled={mutation.isPending} onClick={() => setAskPayment(null)}>
          Voltar
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit((data) => (payablePrice ? setAskPayment(data) : mutation.mutate({ data, payNow: false })))}
      className="space-y-4"
      noValidate
    >
      <Input
        label="CPF"
        inputMode="numeric"
        placeholder="000.000.000-00"
        maxLength={14}
        hint="Usado só para identificar seu cadastro na clínica."
        error={errors.cpf?.message}
        {...register('cpf')}
      />
      <Input label="Nome completo" autoComplete="name" error={errors.name?.message} {...register('name')} />
      <Input label="Celular (WhatsApp)" type="tel" inputMode="tel" autoComplete="tel" placeholder="(11) 99999-9999" error={errors.phone?.message} {...register('phone')} />
      <Input label="E-mail (opcional)" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
      {/* Armadilha para robôs: invisível para pessoas */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
        <label>
          Site
          <input tabIndex={-1} autoComplete="off" {...register('website')} />
        </label>
      </div>
      <div className="space-y-1 rounded-xl border border-slate-100 p-3">
        <Checkbox label="Autorizo a clínica a usar meus dados para agendar e realizar o atendimento." {...register('consent')} />
        {errors.consent && <p className="px-1 text-xs text-rose-600">{errors.consent.message}</p>}
        <Checkbox label="Quero receber lembretes por WhatsApp." {...register('whatsappOptIn')} />
      </div>
      {error && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {needsApproval && (
        <p className="rounded-xl bg-violet-50 p-3 text-sm text-violet-800">
          Este profissional confirma cada pedido. O horário fica reservado e você recebe a resposta pelo WhatsApp; o pagamento, se houver, vem depois da aprovação.
        </p>
      )}
      <Button type="submit" className="w-full" loading={mutation.isPending}>
        {needsApproval ? 'Enviar pedido' : 'Confirmar agendamento'}
      </Button>
    </form>
  );
}

export function Shell({ title, subtitle, children }: { title?: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50 to-slate-50 px-4 py-10">
      <div className="mx-auto max-w-lg">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-brand-600 text-white">
            <Stethoscope className="size-5" />
          </div>
          <div>
            {title && <h1 className="text-lg font-semibold text-slate-900">{title}</h1>}
            {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
          </div>
        </div>
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200/70">{children}</div>
      </div>
    </div>
  );
}

function Step({ title, detail, back, children }: { title: string; detail?: string; back?: () => void; children: ReactNode }) {
  return (
    <section>
      <div className="mb-4 flex items-start gap-2">
        {back && (
          <button type="button" onClick={back} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Voltar">
            <ArrowLeft className="size-4" />
          </button>
        )}
        <div>
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {detail && <p className="text-sm text-slate-500">{detail}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
