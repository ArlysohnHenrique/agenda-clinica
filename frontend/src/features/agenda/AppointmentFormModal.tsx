import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { addMinutes, differenceInMinutes, format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { FileText, MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api';
import { centsToInput, MAX_MONEY_CENTS, MAX_MONEY_MESSAGE, parseMoney, STATUS_LABEL, whatsappLink } from '@/lib/format';
import { queryKeys, useTeam } from '@/lib/queries';
import type { Appointment, AppointmentStatus } from '@/types';
import { PatientPicker } from './PatientPicker';
import { VideoCallActions } from './VideoCallActions';

const DURATIONS = [15, 20, 30, 40, 45, 50, 60, 90, 120];
const STATUSES = Object.keys(STATUS_LABEL) as AppointmentStatus[];

const schema = z.object({
  patient: z
    .object({ id: z.string(), name: z.string() })
    .nullable()
    .refine((v) => v !== null, 'Escolha um paciente'),
  professionalId: z.string().min(1, 'Escolha o profissional'),
  date: z.string().min(1, 'Informe a data'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Informe o horário'),
  duration: z.coerce.number().int().min(5).max(720),
  status: z.enum(['SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELED', 'NO_SHOW']),
  notes: z.string().max(1000, 'Máximo de 1000 caracteres'),
  price: z
    .string()
    .refine((v) => !Number.isNaN(parseMoney(v)), 'Valor inválido (ex.: 150,00)')
    .refine((v) => (parseMoney(v) ?? 0) <= MAX_MONEY_CENTS, MAX_MONEY_MESSAGE),
  videoCall: z.boolean(),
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
    },
  });

  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      const startsAt = new Date(`${data.date}T${data.time}`);
      const body = {
        patientId: data.patient!.id,
        professionalId: data.professionalId,
        startsAt: startsAt.toISOString(),
        endsAt: addMinutes(startsAt, data.duration).toISOString(),
        notes: data.notes,
        priceCents: parseMoney(data.price),
        videoCall: data.videoCall,
        ...(editing && { status: data.status }),
      };
      return editing ? api.patch<Appointment>(`/appointments/${editing.id}`, body) : api.post<Appointment>('/appointments', body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
      toast.success(editing ? 'Agendamento atualizado' : 'Agendamento criado');
      onDone();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar'),
  });

  const durationOptions = (() => {
    const current = editing ? differenceInMinutes(new Date(editing.endsAt), start) : 30;
    return DURATIONS.includes(current) ? DURATIONS : [...DURATIONS, current].sort((a, b) => a - b);
  })();

  return (
    <form onSubmit={handleSubmit((data) => mutation.mutate(data))} className="space-y-4" noValidate>
      <Controller
        control={control}
        name="patient"
        render={({ field }) => <PatientPicker value={field.value ?? null} onChange={field.onChange} error={errors.patient?.message} />}
      />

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

      {editing && (
        <Select label="Situação" {...register('status')}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      )}

      <Input label="Valor (R$)" inputMode="decimal" placeholder="150,00" error={errors.price?.message} {...register('price')} />

      <Checkbox label="Atendimento por videochamada" hint="Permite enviar o link da sala ao paciente pelo WhatsApp." {...register('videoCall')} />

      <Textarea label="Observações" error={errors.notes?.message} {...register('notes')} />

      {editing && <AppointmentShortcuts appointment={editing} onNavigate={onDone} />}

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" loading={mutation.isPending}>
          Salvar
        </Button>
      </div>
    </form>
  );
}

/** Atalhos do agendamento: abrir a ficha do paciente e mandar mensagem pelo WhatsApp (envio manual, gratuito). */
function AppointmentShortcuts({ appointment, onNavigate }: { appointment: Appointment; onNavigate: () => void }) {
  const start = new Date(appointment.startsAt);
  const message = `Olá, ${appointment.patient.name.split(' ')[0]}! Lembrando do seu atendimento em ${format(start, "EEEE, dd/MM 'às' HH:mm", { locale: ptBR })} com ${appointment.professional.name}. Pode confirmar?`;
  const link = appointment.patient.phone ? whatsappLink(appointment.patient.phone, message) : null;

  return (
    <div className="flex flex-wrap gap-2 rounded-xl bg-slate-50 p-3 text-sm">
      <Link to={`/pacientes/${appointment.patient.id}`} onClick={onNavigate} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 hover:bg-white">
        <FileText className="size-4" /> Ficha do paciente
      </Link>
      {link && (
        <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium text-emerald-700 hover:bg-white">
          <MessageCircle className="size-4" /> Enviar lembrete no WhatsApp
        </a>
      )}
      {appointment.reminderSentAt && <span className="self-center text-xs text-slate-500">Lembrete automático enviado</span>}
      {appointment.source === 'ONLINE' && <span className="self-center text-xs text-slate-500">Marcado pela internet</span>}
      {appointment.videoCall && (
        <div className="w-full border-t border-slate-200 pt-3">
          <VideoCallActions appointment={appointment} />
        </div>
      )}
    </div>
  );
}
