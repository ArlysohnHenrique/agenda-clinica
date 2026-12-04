import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api';
import { formatCpf } from '@/lib/format';
import { queryKeys } from '@/lib/queries';
import { isValidCpf } from '@/lib/validation';
import type { Paginated, Patient } from '@/types';

const schema = z.object({
  name: z.string().trim().min(2, 'Informe o nome completo').max(120),
  cpf: z
    .string()
    .trim()
    .refine((v) => v === '' || isValidCpf(v), 'CPF inválido'),
  birthDate: z.string(),
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{10,13}$/.test(v.replace(/\D/g, '')), 'Telefone inválido'),
  email: z.string().trim().refine((v) => v === '' || z.string().email().safeParse(v).success, 'E-mail inválido'),
  notes: z.string().max(2000, 'Máximo de 2000 caracteres'),
  consent: z.boolean(),
  whatsappOptIn: z.boolean(),
});
type FormData = z.infer<typeof schema>;

interface Props {
  open: boolean;
  patient: Patient | null;
  onClose: () => void;
}

export function PatientFormModal({ open, patient, onClose }: Props) {
  return (
    <Modal open={open} onClose={onClose} title={patient ? 'Editar paciente' : 'Novo paciente'} description="Somente o nome é obrigatório.">
      {/* key: reinicia o formulário a cada paciente aberto */}
      <PatientForm key={patient?.id ?? 'new'} patient={patient} onDone={onClose} />
    </Modal>
  );
}

function PatientForm({ patient, onDone }: { patient: Patient | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  // CPF de um paciente arquivado: oferece reativar o cadastro antigo em vez de criar outro.
  const [archivedConflict, setArchivedConflict] = useState<{ id: string; message: string } | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: patient?.name ?? '',
      cpf: patient?.cpf ? formatCpf(patient.cpf) : '',
      birthDate: patient?.birthDate?.slice(0, 10) ?? '',
      phone: patient?.phone ?? '',
      email: patient?.email ?? '',
      notes: patient?.notes ?? '',
      consent: !!patient?.consentAt,
      whatsappOptIn: patient?.whatsappOptIn ?? false,
    },
  });

  // Mesmo telefone em outro paciente: não bloqueia (família divide número), só avisa.
  const phoneDigits = (watch('phone') ?? '').replace(/\D/g, '');
  const { data: samePhone = [] } = useQuery({
    queryKey: ['patients', 'same-phone', phoneDigits],
    queryFn: () => api.get<Paginated<Patient>>('/patients', { q: phoneDigits, page: 1, pageSize: 5, archived: false }),
    enabled: /^\d{10,13}$/.test(phoneDigits),
    select: (page) => page.items.filter((p) => p.id !== patient?.id && p.phone?.replace(/\D/g, '') === phoneDigits),
  });

  const mutation = useMutation({
    mutationFn: (data: FormData) =>
      patient ? api.patch<Patient>(`/patients/${patient.id}`, data) : api.post<Patient>('/patients', data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patientsAll });
      toast.success(patient ? 'Paciente atualizado' : 'Paciente cadastrado');
      onDone();
    },
    onError: (error) => {
      const archivedId = error instanceof ApiError ? error.details.archivedPatientId : undefined;
      if (typeof archivedId === 'string') {
        setArchivedConflict({ id: archivedId, message: error.message });
        return;
      }
      toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar');
    },
  });

  const reactivate = useMutation({
    mutationFn: (id: string) => api.post<Patient>(`/patients/${id}/unarchive`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patientsAll });
      toast.success('Cadastro reativado', { description: 'Confira e atualize os dados na ficha do paciente, se precisar.' });
      onDone();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível reativar'),
  });

  return (
    <form onSubmit={handleSubmit((data) => mutation.mutate(data))} className="space-y-4" noValidate>
      <Input label="Nome completo" autoFocus error={errors.name?.message} {...register('name')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="CPF" inputMode="numeric" placeholder="000.000.000-00" error={errors.cpf?.message} {...register('cpf')} />
        <Input label="Data de nascimento" type="date" error={errors.birthDate?.message} {...register('birthDate')} />
        <Input label="Telefone / WhatsApp" inputMode="tel" placeholder="(11) 99999-9999" error={errors.phone?.message} {...register('phone')} />
        <Input label="E-mail" type="email" error={errors.email?.message} {...register('email')} />
      </div>
      {samePhone.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Este telefone também está no cadastro de <strong>{samePhone.map((p) => p.name).join(', ')}</strong>. Se for outra pessoa da família, pode salvar
          normalmente; se for o mesmo paciente, use o cadastro existente para não duplicar.
        </p>
      )}
      <Textarea label="Observações" hint="Informações administrativas. Dados clínicos vão no prontuário." error={errors.notes?.message} {...register('notes')} />
      <div className="space-y-1 rounded-xl border border-slate-100 p-3">
        <Checkbox
          label="O paciente autorizou o uso dos dados pessoais para o atendimento"
          hint="Consentimento exigido pela LGPD. A data fica registrada."
          {...register('consent')}
        />
        <Checkbox label="Aceita receber lembretes por WhatsApp" {...register('whatsappOptIn')} />
      </div>
      {archivedConflict && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>{archivedConflict.message}</p>
          <Button size="sm" className="mt-2" loading={reactivate.isPending} onClick={() => reactivate.mutate(archivedConflict.id)}>
            Reativar cadastro
          </Button>
        </div>
      )}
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
