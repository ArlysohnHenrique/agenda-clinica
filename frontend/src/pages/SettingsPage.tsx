import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Avatar, Card, PageHeader } from '@/components/ui/misc';
import { AppearanceCard } from '@/features/appearance/AppearanceCard';
import { GoogleConnectCard } from '@/features/agenda/GoogleConnectCard';
import { AvailabilityEditor } from '@/features/availability/AvailabilityEditor';
import { CalendarFeedCard } from '@/features/calendar/CalendarFeedCard';
import { BookingApprovalCard } from '@/features/booking/BookingApprovalCard';
import { ProfessionalProfileCard } from '@/features/documents/ProfessionalProfileCard';
import { api, ApiError } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/format';
import { passwordSchema } from '@/lib/validation';
import { useQueryClient } from '@tanstack/react-query';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Informe a senha atual'),
    newPassword: passwordSchema,
    confirm: z.string(),
  })
  .refine((d) => d.newPassword === d.confirm, { path: ['confirm'], message: 'As senhas não conferem' })
  .refine((d) => d.newPassword !== d.currentPassword, { path: ['newPassword'], message: 'A nova senha deve ser diferente da atual' });
type FormData = z.infer<typeof schema>;

export function SettingsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  if (!user) return null;

  const onSubmit = async (data: FormData) => {
    try {
      await api.post('/users/me/password', { currentPassword: data.currentPassword, newPassword: data.newPassword });
      // O backend encerra todas as sessões após trocar a senha.
      queryClient.clear();
      toast.success('Senha alterada. Entre novamente com a nova senha.');
      navigate('/login', { replace: true });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Não foi possível alterar a senha');
    }
  };

  return (
    <>
      <PageHeader title="Minha conta" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-6">
          <div className="flex items-center gap-4">
            <Avatar name={user.name} color={user.color} className="size-14 text-base" />
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-900">{user.name}</p>
              <p className="truncate text-sm text-slate-500">{user.email}</p>
            </div>
          </div>
          <dl className="mt-6 space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Perfil</dt>
              <dd className="font-medium text-slate-700">{ROLE_LABEL[user.role]}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Clínica</dt>
              <dd className="font-medium text-slate-700">{user.clinic.name}</dd>
            </div>
          </dl>
        </Card>

        <Card className="p-6 lg:col-span-2">
          <h2 className="font-semibold text-slate-900">Alterar senha</h2>
          <p className="mt-1 text-sm text-slate-500">Por segurança, você sairá de todos os dispositivos.</p>
          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 max-w-md space-y-4" noValidate>
            <Input
              label="Senha atual"
              type="password"
              autoComplete="current-password"
              error={errors.currentPassword?.message}
              {...register('currentPassword')}
            />
            <Input
              label="Nova senha"
              type="password"
              autoComplete="new-password"
              hint="Mínimo de 10 caracteres, com letras e números"
              error={errors.newPassword?.message}
              {...register('newPassword')}
            />
            <Input label="Confirme a nova senha" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
            <Button type="submit" loading={isSubmitting}>
              Salvar nova senha
            </Button>
          </form>
        </Card>
      </div>

      <div className="mt-6">
        <AppearanceCard />
      </div>

      {user.role !== 'RECEPTIONIST' && (
        <div className="mt-6">
          <ProfessionalProfileCard userId={user.id} />
        </div>
      )}

      {user.role !== 'RECEPTIONIST' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-5">
          {/* Mais largo que os cartões do Google: cada faixa de horário cabe numa linha só. */}
          <Card className="p-6 lg:col-span-3">
            <h2 className="font-semibold text-slate-900">Meus horários de atendimento</h2>
            <p className="mb-4 mt-1 text-sm text-slate-500">Usados no agendamento online da clínica.</p>
            <AvailabilityEditor userId={user.id} />
          </Card>
          <div className="space-y-6 lg:col-span-2">
            <BookingApprovalCard />
            <GoogleConnectCard />
            <CalendarFeedCard />
          </div>
        </div>
      )}
    </>
  );
}
