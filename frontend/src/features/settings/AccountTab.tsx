import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { ME_KEY, useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Avatar, Card } from '@/components/ui/misc';
import { AppearanceCard } from '@/features/appearance/AppearanceCard';
import { api, ApiError } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/format';
import { queryKeys } from '@/lib/queries';
import { passwordSchema } from '@/lib/validation';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Informe a senha atual'),
    newPassword: passwordSchema,
    confirm: z.string(),
  })
  .refine((d) => d.newPassword === d.confirm, { path: ['confirm'], message: 'As senhas não conferem' })
  .refine((d) => d.newPassword !== d.currentPassword, { path: ['newPassword'], message: 'A nova senha deve ser diferente da atual' });
type FormData = z.infer<typeof schema>;

/** Aba "Minha conta": quem sou, senha, aparência e (quem atende) o WhatsApp dos avisos. */
export function AccountTab() {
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
    <div className="space-y-6">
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

      {user.role !== 'RECEPTIONIST' && <NoticePhoneCard current={user.whatsappPhone ?? null} />}

      <AppearanceCard />
    </div>
  );
}

/** WhatsApp em que o profissional recebe o aviso de cada agendamento feito pelo site. */
function NoticePhoneCard({ current }: { current: string | null }) {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState(current ?? '');
  useEffect(() => setPhone(current ?? ''), [current]);
  const invalid = phone.trim() !== '' && !/^\d{10,13}$/.test(phone.replace(/\D/g, ''));
  const dirty = phone.trim() !== (current ?? '');

  const save = useMutation({
    mutationFn: () => api.patch('/users/me/notice-phone', { whatsappPhone: phone.trim() || null }),
    onSuccess: () => {
      toast.success('WhatsApp dos avisos salvo');
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookingOptions });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar'),
  });

  return (
    <Card className="p-6">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900">
        <MessageCircle className="size-4 text-brand-600" /> WhatsApp para os avisos
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Recebe pelo WhatsApp do sistema o aviso de cada agendamento feito pelo site. Também aparece para o paciente como contato nas mensagens.
      </p>
      <form
        className="mt-4 flex max-w-md flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid && dirty) save.mutate();
        }}
      >
        <Input
          label="Celular com DDD"
          type="tel"
          inputMode="tel"
          placeholder="(11) 99999-0000"
          maxLength={20}
          containerClassName="min-w-56 flex-1"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={invalid ? 'Informe o celular com DDD' : undefined}
        />
        <Button type="submit" loading={save.isPending} disabled={invalid || !dirty}>
          Salvar
        </Button>
      </form>
    </Card>
  );
}
