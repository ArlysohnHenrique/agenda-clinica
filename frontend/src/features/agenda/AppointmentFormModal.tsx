import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { addMinutes, addMonths, addWeeks, differenceInMinutes, format } from 'date-fns';
import { CreditCard, Repeat } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api';
import { centsToInput, formatMoney, MAX_MONEY_CENTS, MAX_MONEY_MESSAGE, METHOD_LABEL, parseMoney, PATIENT_REPLY_LABEL, STATUS_LABEL } from '@/lib/format';
import { queryKeys, useAvailability, useTeam } from '@/lib/queries';
import type { Appointment, AppointmentStatus, BillingMode, PaymentMethod } from '@/types';
import { PaymentBadge, paymentState, sendPaymentLink } from '@/features/payments/PaymentActions';
import { isWithinAvailability } from './availability';
import { PatientPicker } from './PatientPicker';
import { RegisterPaymentModal, useAppointmentActions } from './appointmentActions';
import { ApprovalActions } from './ApprovalActions';

const METHODS = Object.keys(METHOD_LABEL) as PaymentMethod[];
const FORM_ID = 'appointment-form';
const DURATIONS = [15, 20, 30, 40, 45, 50, 60, 90, 120];
const STATUSES = Object.keys(STATUS_LABEL) as AppointmentStatus[];

const FREQUENCIES = [
  { value: 'WEEKLY', label: 'Toda semana' },
  { value: 'BIWEEKLY', label: 'A cada 15 dias' },
  { value: 'MONTHLY', label: 'Todo mês' },
] as const;
type Frequency = (typeof FREQUENCIES)[number]['value'];
interface SeriesResult {
  created: Appointment[];
  skipped: string[];
}
const MAX_COUNT: Record<Frequency, number> = { WEEKLY: 52, BIWEEKLY: 52, MONTHLY: 24 };

/** Data do último atendimento da série (só para mostrar antes de salvar). */
function lastOccurrence(first: Date, frequency: Frequency, count: number): Date {
  if (frequency === 'MONTHLY') return addMonths(first, count - 1);
  return addWeeks(first, (count - 1) * (frequency === 'WEEKLY' ? 1 : 2));
}

const schema = z.object({
  patient: z
    .object({ id: z.string(), name: z.string() })
    .nullable()
    .refine((v) => v !== null, 'Escolha um paciente'),
  professionalId: z.string().min(1, 'Escolha o profissional'),
  date: z.string().min(1, 'Informe a data'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Informe o horário'),
  duration: z.coerce.number().int().min(5).max(720),
  status: z.enum(['PENDING', 'SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELED', 'NO_SHOW']),
  notes: z.string().max(1000, 'Máximo de 1000 caracteres'),
  price: z
    .string()
    .refine((v) => !Number.isNaN(parseMoney(v)), 'Valor inválido (ex.: 150,00)')
    .refine((v) => (parseMoney(v) ?? 0) <= MAX_MONEY_CENTS, MAX_MONEY_MESSAGE),
  videoCall: z.boolean(),
  paymentMethod: z.enum(['PIX', 'CASH', 'CREDIT_CARD', 'DEBIT_CARD', 'BANK_TRANSFER', 'HEALTH_INSURANCE', 'OTHER']),
  repeat: z.boolean(),
  frequency: z.enum(['WEEKLY', 'BIWEEKLY', 'MONTHLY']),
  count: z.coerce.number({ message: 'Informe um número' }).int('Informe um número inteiro'),
  skipConflicts: z.boolean(),
}).superRefine((d, ctx) => {
  if (!d.repeat) return;
  const max = MAX_COUNT[d.frequency];
  if (d.count < 2 || d.count > max) ctx.addIssue({ code: 'custom', path: ['count'], message: `De 2 a ${max} vezes` });
});
type FormInput = z.input<typeof schema>;
type FormData = z.output<typeof schema>;

export type AppointmentModalState =
  | { mode: 'closed' }
  | { mode: 'create'; start: Date }
  | { mode: 'edit'; appointment: Appointment };

interface Props {
  state: AppointmentModalState;
  onClose: () => void;
}

export function AppointmentFormModal({ state, onClose }: Props) {
  const key = state.mode === 'edit' ? state.appointment.id : state.mode === 'create' ? state.start.toISOString() : 'closed';
  return (
    <Modal open={state.mode !== 'closed'} onClose={onClose} title={state.mode === 'edit' ? 'Editar agendamento' : 'Novo agendamento'}>
      {state.mode !== 'closed' && <AppointmentForm key={key} state={state} onDone={onClose} />}
    </Modal>
  );
}

function AppointmentForm({ state, onDone }: { state: Exclude<AppointmentModalState, { mode: 'closed' }>; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { user, hasRole } = useAuth();
  const { data: team = [] } = useTeam();
  const isProfessional = hasRole('PROFESSIONAL');
  const professionals = team.filter((m) => m.active && (m.role === 'PROFESSIONAL' || m.role === 'ADMIN'));

  const editing = state.mode === 'edit' ? state.appointment : null;
  const start = editing ? new Date(editing.startsAt) : state.mode === 'create' ? state.start : new Date();

  const {
    register,
    control,
    handleSubmit,
    watch,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      patient: editing ? { id: editing.patient.id, name: editing.patient.name } : null,
      professionalId: editing?.professional.id ?? (isProfessional ? user?.id : '') ?? '',
      date: format(start, 'yyyy-MM-dd'),
      time: format(start, 'HH:mm'),
      duration: editing ? differenceInMinutes(new Date(editing.endsAt), start) : 30,
      status: editing?.status ?? 'SCHEDULED',
      notes: editing?.notes ?? '',
      price: centsToInput(editing?.priceCents),
      videoCall: editing?.videoCall ?? false,
      paymentMethod: editing?.paymentMethod ?? 'PIX',
      repeat: false,
      frequency: 'WEEKLY',
      count: 4,
      skipConflicts: false,
    },
  });
  // Com um só profissional na clínica, ele já vem escolhido.
  const onlyProfessionalId = professionals.length === 1 ? professionals[0].id : null;
  useEffect(() => {
    if (!editing && onlyProfessionalId && !getValues('professionalId')) setValue('professionalId', onlyProfessionalId, { shouldValidate: true });
  }, [editing, onlyProfessionalId, getValues, setValue]);

  // Ao salvar um novo agendamento, abre a janela da forma de pagamento antes de gravar.
  const [paymentStep, setPaymentStep] = useState<FormData | null>(null);
  // Paciente de mensalidade ou pacote: a sessão não é cobrada sozinha.
  const [pickedBilling, setPickedBilling] = useState<BillingMode | null>(editing?.patient.billingMode ?? null);
  // Paciente escolhido na lista sem data de nascimento: só avisa, não impede de agendar.
  const [missingBirthDate, setMissingBirthDate] = useState(false);

  const [repeat, frequency, count, date, time, duration, selectedProfessionalId] = watch(['repeat', 'frequency', 'count', 'date', 'time', 'duration', 'professionalId']);

  // Encaixe fora do horário de atendimento: permitido, mas avisado.
  const { data: availability } = useAvailability(selectedProfessionalId || undefined);
  const outsideHours = (() => {
    if (!availability?.length || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !/^\d{2}:\d{2}$/.test(time ?? '')) return false;
    const [h, m] = time.split(':').map(Number);
    const startMinute = h * 60 + m;
    const weekday = new Date(`${date}T12:00:00`).getDay();
    return !isWithinAvailability(availability, weekday, startMinute, startMinute + Number(duration));
  })();
  const professionalName = professionals.find((p) => p.id === selectedProfessionalId)?.name ?? user?.name;

  const mutation = useMutation({
    mutationFn: (data: FormData & { chargeNow?: boolean }): Promise<Appointment | SeriesResult> => {
      const startsAt = new Date(`${data.date}T${data.time}`);
      const body = {
        patientId: data.patient!.id,
        professionalId: data.professionalId,
        startsAt: startsAt.toISOString(),
        endsAt: addMinutes(startsAt, data.duration).toISOString(),
        notes: data.notes,
        priceCents: parseMoney(data.price),
        paymentMethod: data.paymentMethod,
        videoCall: data.videoCall,
        ...(editing && { status: data.status }),
      };
      if (editing) return api.patch<Appointment>(`/appointments/${editing.id}`, body);
      if (data.repeat) {
        return api.post<SeriesResult>('/appointments/series', {
          ...body,
          frequency: data.frequency,
          count: data.count,
          skipConflicts: data.skipConflicts,
        });
      }
      return api.post<Appointment>('/appointments', body);
    },
    onSuccess: (result, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
      if (result && 'created' in result) {
        toast.success(`${result.created.length} atendimentos marcados`, {
          description: result.skipped.length ? `Horários ocupados, não marcados: ${result.skipped.join('; ')}` : undefined,
        });
      } else if (!editing && coveredElsewhere(result)) {
        toast.success('Agendamento criado', { description: coveredElsewhere(result) ?? undefined });
      } else if (!editing && result.priceCents && !variables.chargeNow) {
        // Já oferece a cobrança: um clique envia o link de pagamento pelo WhatsApp.
        toast.success('Agendamento criado', {
          duration: 10_000,
          action: {
            label: 'Cobrar pelo WhatsApp',
            onClick: () =>
              void sendPaymentLink(result)
                .then(() => queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll }))
                .catch((error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível gerar a cobrança')),
          },
        });
      } else {
        toast.success(editing ? 'Agendamento atualizado' : 'Agendamento criado');
      }
      onDone();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar'),
  });

  /** Salva e, no atendimento online, já manda a cobrança (PIX ou cartão) pelo WhatsApp. */
  const saveAndCharge = async (data: FormData) => {
    // No celular, a janela do WhatsApp precisa abrir ainda dentro do clique (senão o navegador bloqueia).
    let created: Appointment;
    try {
      created = (await mutation.mutateAsync({ ...data, chargeNow: true })) as Appointment;
    } catch {
      // o erro ao salvar já aparece pela própria mutation
      return;
    }
    const covered = coveredElsewhere(created);
    if (covered) {
      toast.info('A cobrança não foi enviada', { description: covered });
      return;
    }
    try {
      await sendPaymentLink(created);
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
    } catch (error) {
      toast.error('Agendamento salvo, mas a cobrança não foi enviada', { description: error instanceof ApiError ? error.message : undefined });
    }
  };

  const onSubmit = (data: FormData) => {
    if (editing) mutation.mutate(data);
    else setPaymentStep(data);
  };

  const durationOptions = (() => {
    const current = editing ? differenceInMinutes(new Date(editing.endsAt), start) : 30;
    return DURATIONS.includes(current) ? DURATIONS : [...DURATIONS, current].sort((a, b) => a - b);
  })();

  return (
    // Os atalhos (recebimento, cobrança, sala do Meet) abrem outras janelas com formulários próprios:
    // ficam FORA deste formulário, porque formulário dentro de formulário faz o navegador enviar o errado.
    <div className="space-y-4">
      {editing?.status === 'PENDING' && (
        <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50 p-3">
          <p className="text-sm text-violet-900">
            <strong>Pedido feito pelo site, aguardando aprovação.</strong> O horário está reservado. Sem resposta até 2 horas antes, o pedido é cancelado sozinho.
          </p>
          <ApprovalActions appointment={editing} onDone={onDone} />
        </div>
      )}
      <form id={FORM_ID} onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Controller
          control={control}
          name="patient"
          render={({ field }) => (
            <PatientPicker
              value={field.value ?? null}
              onChange={(picked) => {
                field.onChange(picked);
                setPickedBilling(picked?.billingMode ?? null);
                setMissingBirthDate(picked?.birthDate === null);
                // O valor da sessão do paciente preenche o campo (se ainda estiver vazio).
                if (picked?.sessionPriceCents && !getValues('price')) setValue('price', centsToInput(picked.sessionPriceCents));
              }}
              error={errors.patient?.message}
            />
          )}
        />
        {missingBirthDate && (
          <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
            Paciente sem data de nascimento: não vai receber a mensagem de aniversário. Complete no cadastro do paciente.
          </p>
        )}

        {isProfessional ? (
          // Profissional agenda apenas para si: o valor já vem preenchido no formulário.
          <div className="space-y-1.5">
            <span className="block text-sm font-medium text-slate-700">Profissional</span>
            <p className="flex h-11 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-600">{user?.name}</p>
          </div>
        ) : (
          <Select label="Profissional" error={errors.professionalId?.message} {...register('professionalId')}>
            <option value="">Selecione</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.specialty ? ` · ${p.specialty}` : ''}
              </option>
            ))}
          </Select>
        )}

        <div className="grid grid-cols-3 gap-3">
          <Input label="Data" type="date" error={errors.date?.message} {...register('date')} />
          <Input label="Início" type="time" step={300} error={errors.time?.message} {...register('time')} />
          <Select label="Duração" {...register('duration')}>
            {durationOptions.map((d) => (
              <option key={d} value={d}>
                {d} min
              </option>
            ))}
          </Select>
        </div>

        {outsideHours && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            Fora do horário de atendimento de {professionalName}. Se for um encaixe combinado, pode salvar normalmente.
          </p>
        )}

        {editing && (
          <Select label="Situação" {...register('status')}>
            {/* "Aguardando aprovação" só existe nos pedidos do site (aprovar/recusar pelos botões acima). */}
            {STATUSES.filter((s) => s !== 'PENDING' || editing.status === 'PENDING').map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        )}

        {editing ? (
          <div className="grid grid-cols-2 gap-3">
            <Input label="Valor (R$)" inputMode="decimal" placeholder="150,00" error={errors.price?.message} {...register('price')} />
            <Select label="Forma de pagamento" {...register('paymentMethod')}>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </Select>
          </div>
        ) : (
          <Input label="Valor (R$)" inputMode="decimal" placeholder="150,00" error={errors.price?.message} {...register('price')} />
        )}

        <Checkbox label="Atendimento por videochamada" hint="Permite enviar o link da sala ao paciente pelo WhatsApp." {...register('videoCall')} />

        {!editing && (
          <div className="space-y-3 rounded-xl border border-slate-200 p-3">
            <Checkbox label="Repetir" hint="Marca os próximos atendimentos no mesmo horário, de uma vez." {...register('repeat')} />
            {repeat && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Select label="Frequência" {...register('frequency')}>
                    {FREQUENCIES.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="Quantas vezes (total)"
                    type="number"
                    min={2}
                    max={MAX_COUNT[frequency]}
                    inputMode="numeric"
                    error={errors.count?.message}
                    {...register('count')}
                  />
                </div>
                <SeriesPreview date={date} time={time} frequency={frequency} count={Number(count)} />
                <Checkbox label="Pular horários ocupados" hint="Sem isso, se alguma data já estiver ocupada, nada é marcado e as datas aparecem para você." {...register('skipConflicts')} />
              </>
            )}
          </div>
        )}

        <Textarea label="Observações" error={errors.notes?.message} {...register('notes')} />
      </form>

      {editing?.seriesId && <CancelFollowing appointment={editing} onDone={onDone} />}

      {editing && <AppointmentShortcuts appointment={editing} onNavigate={onDone} />}

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" form={FORM_ID} loading={mutation.isPending}>
          Salvar
        </Button>
      </div>

      <Modal open={paymentStep !== null} onClose={() => setPaymentStep(null)} title={paymentStep?.videoCall && !paymentStep.repeat ? 'Atendimento online' : 'Forma de pagamento'} description={paymentStep ? paymentSummary(paymentStep) : undefined}>
        {paymentStep && (
          <PaymentStep
            data={paymentStep}
            billingMode={pickedBilling}
            saving={mutation.isPending}
            onBack={() => setPaymentStep(null)}
            onSave={(method) => {
              setValue('paymentMethod', method);
              mutation.mutate({ ...paymentStep, paymentMethod: method });
            }}
            onSaveAndCharge={(method) => {
              setValue('paymentMethod', method);
              void saveAndCharge({ ...paymentStep, paymentMethod: method });
            }}
          />
        )}
      </Modal>
    </div>
  );
}

/** Sessão que não se cobra sozinha: explica por quê (pacote ou mensalidade). */
function coveredElsewhere(appointment: Appointment): string | null {
  if (appointment.package) return appointment.package.paidAt ? 'Sessão coberta pelo pacote já pago.' : 'Sessão do pacote: a cobrança é a do pacote, na ficha do paciente.';
  if (appointment.patient.billingMode === 'MONTHLY') return 'Paciente de mensalidade: a sessão entra na cobrança do mês.';
  return null;
}

function paymentSummary(data: FormData): string {
  const cents = parseMoney(data.price);
  const who = data.patient?.name ?? '';
  return cents ? `${who} · ${formatMoney(cents)}` : who;
}

/**
 * Janela que aparece ao salvar um novo agendamento.
 * - Presencial: como o paciente vai pagar (Pix já marcado).
 * - Online (videochamada): só a pergunta "enviar cobrança?"; marcando, o botão vira "Salvar e enviar cobrança".
 *   Sem marcar, salva e a clínica combina o pagamento por fora (ex.: manda o Pix depois).
 */
function PaymentStep({
  data,
  billingMode,
  saving,
  onBack,
  onSave,
  onSaveAndCharge,
}: {
  data: FormData;
  billingMode: BillingMode | null;
  saving: boolean;
  onBack: () => void;
  onSave: (method: PaymentMethod) => void;
  onSaveAndCharge: (method: PaymentMethod) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>(data.paymentMethod);
  const [sendCharge, setSendCharge] = useState(false);
  const hasPrice = !!parseMoney(data.price);
  const online = data.videoCall && !data.repeat;
  // Mensalidade ou pacote: a sessão não é cobrada sozinha.
  const covered = billingMode === 'MONTHLY' || billingMode === 'PACKAGE';

  return (
    <div className="space-y-4">
      {online && covered ? (
        <p className="rounded-xl bg-brand-50 p-3 text-sm text-brand-800">
          {billingMode === 'MONTHLY'
            ? 'Paciente de mensalidade: esta sessão entra na cobrança do mês, enviada sozinha no dia combinado.'
            : 'Paciente de pacote: esta sessão usa uma do pacote. A cobrança é a do pacote, na ficha do paciente.'}
        </p>
      ) : online ? (
        <div className="rounded-xl border border-slate-200 p-3">
          <Checkbox
            label="Deseja enviar a cobrança?"
            hint={
              hasPrice
                ? 'Ao salvar, o sistema envia sozinho ao paciente, pelo WhatsApp, o link para pagar por PIX ou cartão. O pagamento entra sozinho no financeiro.'
                : 'Informe o valor do atendimento para enviar a cobrança.'
            }
            checked={sendCharge}
            disabled={!hasPrice}
            onChange={(e) => setSendCharge(e.target.checked)}
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma de pagamento">
            {METHODS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                onClick={() => setMethod(m)}
                className={
                  method === m
                    ? 'rounded-xl border-2 border-brand-500 bg-brand-50 px-3 py-2.5 text-left text-sm font-semibold text-brand-800'
                    : 'rounded-xl border border-slate-200 px-3 py-2.5 text-left text-sm text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }
              >
                {METHOD_LABEL[m]}
              </button>
            ))}
          </div>
          {data.repeat && <p className="text-xs text-slate-500">Vale para todos os atendimentos da repetição.</p>}
        </>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="secondary" onClick={onBack}>
          Voltar
        </Button>
        {online && sendCharge && !covered ? (
          <Button loading={saving} onClick={() => onSaveAndCharge(method)}>
            <CreditCard className="size-4" /> Salvar e enviar cobrança
          </Button>
        ) : (
          <Button loading={saving} onClick={() => onSave(method)}>
            Salvar
          </Button>
        )}
      </div>
    </div>
  );
}

function SeriesPreview({ date, time, frequency, count }: { date: string; time: string; frequency: Frequency; count: number }) {
  const first = new Date(`${date}T${time}`);
  if (Number.isNaN(first.getTime()) || !Number.isInteger(count) || count < 2 || count > MAX_COUNT[frequency]) return null;
  return (
    <p className="flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
      <Repeat className="size-4 shrink-0" />
      {count} atendimentos, de {format(first, 'dd/MM/yyyy')} até {format(lastOccurrence(first, frequency, count), 'dd/MM/yyyy')}, às {time}.
    </p>
  );
}

/** Atendimento de uma repetição: cancela este e os próximos ainda marcados. */
function CancelFollowing({ appointment, onDone }: { appointment: Appointment; onDone: () => void }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => api.post<{ canceled: number }>(`/appointments/${appointment.id}/cancel-following`),
    onSuccess: ({ canceled }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
      toast.success(canceled === 1 ? '1 atendimento cancelado' : `${canceled} atendimentos cancelados`);
      onDone();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível cancelar'),
  });
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
      <span className="inline-flex items-center gap-1.5">
        <Repeat className="size-4" /> Faz parte de uma repetição
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        loading={mutation.isPending}
        className="hover:bg-rose-50"
        onClick={() => {
          if (window.confirm('Cancelar este atendimento e os próximos desta repetição? Os já realizados não mudam.')) mutation.mutate();
        }}
      >
        <span className="text-rose-700">Cancelar esta e as próximas</span>
      </Button>
    </div>
  );
}

/**
 * Ações do agendamento, organizadas por assunto (as mesmas do menu "⋯" da agenda):
 * situação do lembrete e da resposta, paciente, pagamento e videochamada.
 */
function AppointmentShortcuts({ appointment, onNavigate }: { appointment: Appointment; onNavigate: () => void }) {
  const [registering, setRegistering] = useState(false);
  // A sala depende da caixa "videochamada" deste formulário: só aparece quando o atendimento já está salvo assim.
  const groups = useAppointmentActions(appointment, { onRegister: () => setRegistering(true), onNavigate }).filter(
    (g) => g.key !== 'video' || appointment.videoCall,
  );
  const payment = paymentState(appointment);
  const paymentNote =
    payment === 'PAID'
      ? 'Recebimento lançado no financeiro.'
      : payment === 'PACKAGE_PAID'
        ? `Coberta pelo pacote de ${appointment.package!.sessions} sessões, já pago.`
        : payment === 'PACKAGE_DUE'
          ? `Sessão do pacote de ${appointment.package!.sessions} sessões; a cobrança é a do pacote.`
          : payment === 'MONTHLY'
            ? 'Entra na cobrança da mensalidade.'
            : null;
  const chips = [
    appointment.patientReply && {
      label: `${PATIENT_REPLY_LABEL[appointment.patientReply]}${appointment.patientRepliedAt ? ` em ${format(new Date(appointment.patientRepliedAt), "dd/MM 'às' HH:mm")}` : ''}`,
      className:
        appointment.patientReply === 'RESCHEDULE'
          ? 'bg-amber-100 text-amber-800'
          : appointment.patientReply === 'CONFIRMED'
            ? 'bg-emerald-100 text-emerald-800'
            : 'bg-rose-100 text-rose-800',
    },
    appointment.reminderSentAt && { label: 'Lembrete automático enviado', className: 'bg-slate-100 text-slate-600' },
    appointment.source === 'ONLINE' && { label: 'Marcado pela internet', className: 'bg-slate-100 text-slate-600' },
  ].filter((c): c is { label: string; className: string } => !!c);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/60" aria-label="Ações do agendamento">
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 px-4 py-2.5">
          {chips.map((c) => (
            <span key={c.label} className={`rounded-full px-2 py-0.5 text-xs font-medium ${c.className}`}>
              {c.label}
            </span>
          ))}
        </div>
      )}
      {groups.map((group) => (
        <div key={group.key} className="border-b border-slate-200 px-4 py-3 last:border-b-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{group.title}</h3>
            {group.key === 'payment' && <PaymentBadge appointment={appointment} />}
          </div>
          <div className="flex flex-wrap gap-2">
            {group.actions.map((action) => (
              <Button
                key={action.key}
                size="sm"
                variant="secondary"
                disabled={action.disabled}
                loading={action.loading}
                title={action.hint}
                onClick={action.onClick}
              >
                {!action.loading && <action.icon className="size-4" />} {action.label}
              </Button>
            ))}
          </div>
          {group.key === 'video' && !appointment.meetingUrl && group.actions.some((a) => a.disabled) && (
            <p className="mt-2 text-xs text-slate-500">Entrar, enviar e copiar o link ficam disponíveis depois de criar a sala.</p>
          )}
        </div>
      ))}
      {paymentNote && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm text-slate-600">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pagamento</h3>
          <PaymentBadge appointment={appointment} />
          <span>{paymentNote}</span>
          {payment !== 'PAID' && (
            <Link to={`/pacientes/${appointment.patient.id}?aba=cobranca`} onClick={onNavigate} className="font-medium text-brand-700 hover:underline">
              Ver cobrança
            </Link>
          )}
        </div>
      )}
      <RegisterPaymentModal appointment={registering ? appointment : null} onClose={() => setRegistering(false)} />
    </section>
  );
}
