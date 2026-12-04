import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { api, ApiError } from '@/lib/api';
import type { Me } from '@/types';
import { AuthShell } from './AuthShell';
import { DEMO_LOGIN } from './LandingPage';

const schema = z.object({
  email: z.string().trim().email('Informe um e-mail válido'),
  password: z.string().min(1, 'Informe sua senha'),
});
type FormData = z.infer<typeof schema>;

export function LoginPage() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { from?: string; demo?: boolean } | null;
  const from = state?.from;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    // Vindo do botão "Ver demonstração": já traz a conta pública preenchida.
    defaultValues: state?.demo ? DEMO_LOGIN : undefined,
  });

  const onSubmit = async (data: FormData) => {
    try {
      const user = await api.post<Me>('/auth/login', data);
      setUser(user);
      // Só redireciona para caminhos internos (evita redirecionamento aberto).
      navigate(from?.startsWith('/') && !from.startsWith('//') ? from : '/', { replace: true });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Não foi possível entrar');
    }
  };

  return (
    <AuthShell title="Bem-vindo de volta" subtitle="Entre para acessar a agenda do seu consultório.">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Input label="E-mail" type="email" autoComplete="email" autoFocus error={errors.email?.message} {...register('email')} />
        <Input label="Senha" type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
        <Button type="submit" className="w-full" loading={isSubmitting}>
          Entrar
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        Ainda não tem conta?{' '}
        <Link to="/cadastro" className="font-medium text-brand-700 hover:underline">
          Cadastre sua clínica
        </Link>
      </p>
      <p className="mt-2 text-center text-sm text-slate-500">
        <Link to="/conheca" className="hover:underline">
          Conheça o sistema
        </Link>
      </p>
    </AuthShell>
  );
}
