import { zodResolver } from '@hookform/resolvers/zod';
import { Gift, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { api, ApiError } from '@/lib/api';
import { usePublicPricing } from '@/lib/queries';
import { trackSignUp } from '@/lib/adsTracking';
import { passwordSchema } from '@/lib/validation';
import type { Me } from '@/types';
import { AuthShell } from './AuthShell';

const schema = z
  .object({
    clinicName: z.string().trim().min(2, 'Informe o nome da clínica').max(120),
    name: z.string().trim().min(2, 'Informe seu nome').max(120),
    email: z.string().trim().email('Informe um e-mail válido'),
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((data) => data.password === data.confirm, { path: ['confirm'], message: 'As senhas não conferem' });
type FormData = z.infer<typeof schema>;

export function RegisterPage() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const trialDays = usePublicPricing().data?.trialDays ?? 0;
  /** E-mail para onde foi o link de confirmação (com o envio de e-mail ligado no servidor). */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const onSubmit = async (data: FormData) => {
    try {
      const payload = { clinicName: data.clinicName, name: data.name, email: data.email, password: data.password };
      const result = await api.post<Me | { pending: true }>('/auth/register', payload);
      // Conversão dos anúncios (só se a pessoa aceitou os cookies).
      await trackSignUp();
      if ('pending' in result) {
        setSentTo(data.email.trim());
        return;
      }
      setUser(result);
      toast.success('Clínica criada! Bem-vindo.');
      navigate('/', { replace: true });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Não foi possível concluir o cadastro');
    }
  };

  if (sentTo) return <CheckEmail email={sentTo} />;

  return (
    <AuthShell variant="register" title="Crie a conta da clínica" subtitle="Você será o administrador e poderá convidar a equipe depois.">
      {trialDays > 0 && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-[#fbf3e4] px-3.5 py-3 text-[13px] text-[#7a5317]">
          <Gift className="mt-px size-[18px] shrink-0" />
          <span>
            Você ganha <b>{trialDays === 1 ? '1 dia' : `${trialDays} dias`} do plano Profissional</b> para experimentar tudo. Depois, escolhe se quer assinar.
          </span>
        </div>
      )}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Input label="Nome da clínica" autoFocus error={errors.clinicName?.message} {...register('clinicName')} />
        <Input label="Seu nome" autoComplete="name" error={errors.name?.message} {...register('name')} />
        <Input label="E-mail" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Senha"
            type="password"
            autoComplete="new-password"
            hint="Mínimo de 10 caracteres, com letras e números"
            error={errors.password?.message}
            {...register('password')}
          />
          <Input label="Confirme a senha" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
        </div>
        <Button type="submit" className="h-12 w-full" loading={isSubmitting}>
          Criar conta
        </Button>
        <p className="text-center text-xs text-slate-500">
          Ao criar a conta, você concorda com os{' '}
          <Link to="/termos" target="_blank" className="font-medium text-brand-700 hover:underline">
            Termos de Uso
          </Link>{' '}
          e a{' '}
          <Link to="/privacidade" target="_blank" className="font-medium text-brand-700 hover:underline">
            Política de Privacidade
          </Link>
          .
        </p>
      </form>
      <p className="mt-6 text-center text-sm text-slate-600">
        Já tem conta?{' '}
        <Link to="/login" className="font-bold text-brand-700 hover:underline">
          Entrar
        </Link>
      </p>
    </AuthShell>
  );
}

/** Depois do cadastro: pede para abrir o link do e-mail (com opção de reenviar). */
function CheckEmail({ email }: { email: string }) {
  const [resending, setResending] = useState(false);
  const resend = async () => {
    setResending(true);
    try {
      await api.post('/auth/resend-verification', { email });
      toast.success('Se houver um cadastro aguardando confirmação, enviamos um novo link.');
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Não foi possível reenviar agora');
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthShell title="Confira seu e-mail" subtitle="Falta só um passo para ativar sua clínica.">
      <div className="space-y-4 text-sm text-slate-600">
        <MailCheck className="size-10 text-brand-600" />
        <p>
          Enviamos uma mensagem para <strong className="text-slate-900">{email}</strong>. Abra o link dela para confirmar o e-mail e entrar no sistema. O link
          vale 24 horas.
        </p>
        <p>Não chegou? Confira a caixa de spam ou peça um novo link.</p>
        <Button variant="secondary" className="w-full" loading={resending} onClick={() => void resend()}>
          Reenviar link
        </Button>
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        Já confirmou?{' '}
        <Link to="/login" className="font-medium text-brand-700 hover:underline">
          Entrar
        </Link>
      </p>
    </AuthShell>
  );
}
