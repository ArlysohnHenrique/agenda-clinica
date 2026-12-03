import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api';
import { parseSpecialties, ROLE_LABEL, specialtiesError } from '@/lib/format';
import { queryKeys } from '@/lib/queries';
import { passwordSchema } from '@/lib/validation';
import type { Role, TeamMember } from '@/types';

const ROLES = Object.keys(ROLE_LABEL) as Role[];
const COLORS = ['#0d9488', '#4f46e5', '#db2777', '#ea580c', '#16a34a', '#0284c7', '#7c3aed', '#ca8a04'];

/** Na edição, e-mail e senha não são alterados por este formulário. */
function makeSchema(editing: boolean) {
  return z.object({
    name: z.string().trim().min(2, 'Informe o nome').max(120),
    role: z.enum(['ADMIN', 'PROFESSIONAL', 'RECEPTIONIST']),
    specialty: z.string().trim().max(120),
    specialties: z.string().superRefine((v, ctx) => {
      const error = specialtiesError(v);
      if (error) ctx.addIssue({ code: 'custom', message: error });
    }),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    email: editing ? z.string() : z.string().trim().email('Informe um e-mail válido'),
    password: editing ? z.string() : passwordSchema,
  });
}
type FormData = z.infer<ReturnType<typeof makeSchema>>;

interface Props {
  open: boolean;
  member: TeamMember | null;
  onClose: () => void;
}

export function UserFormModal({ open, member, onClose }: Props) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={member ? 'Editar membro da equipe' : 'Adicionar à equipe'}
      description={member ? undefined : 'Defina uma senha provisória e repasse à pessoa por um canal seguro.'}
    >
      <UserForm key={member?.id ?? 'new'} member={member} onDone={onClose} />
    </Modal>
  );
}

function UserForm({ member, onDone }: { member: TeamMember | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isSelf = !!member && member.id === user?.id;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(makeSchema(!!member)),
    defaultValues: {
      name: member?.name ?? '',
      role: member?.role ?? 'PROFESSIONAL',
      specialty: member?.specialty ?? '',
      specialties: member?.specialties.join(', ') ?? '',
      color: member?.color ?? COLORS[0],
      email: '',
      password: '',
    },
  });
  const color = watch('color');

  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      // O próprio administrador não envia o papel (o backend também bloqueia a troca).
      const base = { name: data.name, specialty: data.specialty, specialties: parseSpecialties(data.specialties), color: data.color, ...(!isSelf && { role: data.role }) };
      return member
        ? api.patch<TeamMember>(`/users/${member.id}`, base)
        : api.post<TeamMember>('/users', { ...base, email: data.email, password: data.password });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.team });
      toast.success(member ? 'Dados atualizados' : 'Membro adicionado');
      onDone();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar'),
  });

  return (
    <form onSubmit={handleSubmit((data) => mutation.mutate(data))} className="space-y-4" noValidate>
      <Input label="Nome" autoFocus error={errors.name?.message} {...register('name')} />
      {!member && (
        <>
          <Input label="E-mail de acesso" type="email" autoComplete="off" error={errors.email?.message} {...register('email')} />
          <Input
            label="Senha provisória"
            type="password"
            autoComplete="new-password"
            hint="Mínimo de 10 caracteres, com letras e números"
            error={errors.password?.message}
            {...register('password')}
          />
        </>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {isSelf ? (
          <div className="space-y-1.5">
            <span className="block text-sm font-medium text-slate-700">Perfil de acesso</span>
            <p className="flex h-11 items-center rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-600">{member && ROLE_LABEL[member.role]}</p>
          </div>
        ) : (
          <Select label="Perfil de acesso" {...register('role')}>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABEL[role]}
              </option>
            ))}
          </Select>
        )}
        <Input label="Profissão / especialidade principal" placeholder="Ex.: Psicologia" error={errors.specialty?.message} {...register('specialty')} />
      </div>
      <Input
        label="Especialidades e áreas de atuação"
        placeholder="Ex.: TCC, Ansiedade, Terapia de casal"
        hint="Separe por vírgula (até 10). Aparecem nos documentos."
        error={errors.specialties?.message}
        {...register('specialties')}
      />
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">Cor na agenda</legend>
        <div className="flex flex-wrap gap-2">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setValue('color', c)}
              className="size-8 rounded-full ring-offset-2 transition"
              style={{ backgroundColor: c, boxShadow: color === c ? `0 0 0 2px white, 0 0 0 4px ${c}` : undefined }}
              aria-label={`Cor ${c}`}
              aria-pressed={color === c}
            />
          ))}
        </div>
      </fieldset>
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
