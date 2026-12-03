import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ArrowLeft, CalendarCheck, Stethoscope } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useParams } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input } from '@/components/ui/Field';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import type { PublicClinic } from '@/types';

const DAYS_SHOWN = 21;

/** Hoje (AAAA-MM-DD) no fuso da clínica. */
function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
/** Datas AAAA-MM-DD são exibidas em UTC para não mudarem de dia por causa do fuso do visitante. */
function dayLabel(ymd: string) {
  const date = new Date(`${ymd}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { ...o, timeZone: 'UTC' }).format(date);
  return { weekday: f({ weekday: 'short' }).replace('.', ''), day: f({ day: 'numeric' }), month: f({ month: 'short' }).replace('.', '') };
}

const schema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome completo').max(120),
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

interface Confirmation {
  startsAt: string;
  professionalName: string;
}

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
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState('');
  const [done, setDone] = useState<Confirmation | null>(null);

  const days = useMemo(() => {
    if (!clinic) return [];
    const today = todayIn(clinic.timezone);
    return Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(today, i));
  }, [clinic]);

  const slotsQuery = useQuery({
    queryKey: ['public', slug, 'slots', professionalId, date],
    queryFn: () => api.get<string[]>(`/public/booking/${encodeURIComponent(slug)}/slots`, { professionalId, date }),
    enabled: !!professionalId && !!date,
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
          <h2 className="text-xl font-semibold text-slate-900">Agendamento confirmado</h2>
          <p className="mt-2 text-slate-600">
            {fullFmt.format(new Date(done.startsAt))}
            {done.professionalName && <> com {done.professionalName}</>}.
          </p>
          <p className="mt-4 text-sm text-slate-500">Se precisar remarcar ou cancelar, entre em contato com a clínica.</p>
        </div>
      </Shell>
    );
  }

  const professional = clinic.professionals.find((p) => p.id === professionalId);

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
                    setDate(days[0] ?? '');
                    setSlot('');
                  }}
                  className="rounded-xl border border-slate-200 p-4 text-left transition hover:border-brand-500 hover:bg-brand-50"
                >
                  <p className="font-medium text-slate-900">{p.name}</p>
                  {p.specialty && <p className="text-sm text-slate-500">{p.specialty}</p>}
                </button>
              ))}
            </div>
          )}
        </Step>
      ) : !slot ? (
        <Step
          title="2. Escolha o dia e o horário"
          back={() => {
            setProfessionalId('');
            setDate('');
          }}
          detail={professional.name}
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
        <Step title="3. Seus dados" back={() => setSlot('')} detail={`${professional.name} · ${fullFmt?.format(new Date(slot))}`}>
          <BookingForm
            slug={slug}
            professionalId={professionalId}
            startsAt={slot}
            onBooked={setDone}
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
  onBooked,
  onSlotTaken,
}: {
  slug: string;
  professionalId: string;
  startsAt: string;
  onBooked: (c: Confirmation) => void;
  onSlotTaken: () => void;
}) {
  const [error, setError] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', phone: '', email: '', whatsappOptIn: true, website: '' },
  });

  const mutation = useMutation({
    mutationFn: (data: FormData) =>
      api.post<Confirmation>(`/public/booking/${encodeURIComponent(slug)}/appointments`, { ...data, professionalId, startsAt }),
    onSuccess: onBooked,
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        setError(e.message);
        onSlotTaken();
      } else setError(e instanceof ApiError ? e.message : 'Não foi possível agendar. Tente novamente.');
    },
  });

  return (
    <form onSubmit={handleSubmit((data) => mutation.mutate(data))} className="space-y-4" noValidate>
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
      <Button type="submit" className="w-full" loading={mutation.isPending}>
        Confirmar agendamento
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
