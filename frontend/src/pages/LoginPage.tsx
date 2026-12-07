import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, PlayCircle } from 'lucide-react';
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
    reset,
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
        <div>
          <Input label="Senha" type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
          <div className="mt-1.5 text-right">
            <Link to="/esqueci-senha" className="text-[13px] font-medium text-brand-700 hover:underline">
              Esqueci minha senha
            </Link>
          </div>
        </div>
        <Button type="submit" className="h-12 w-full" loading={isSubmitting}>
          Entrar
        </Button>
      </form>
      <div className="my-5 flex items-center gap-3 text-[13px] text-slate-400 before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200">ou</div>
      <button
        type="button"
        disabled={isSubmitting}
        onClick={() => {
          // Entra direto na clínica de demonstração (conta pública, dados fictícios).
          reset(DEMO_LOGIN);
          void handleSubmit(onSubmit)();
        }}
        className="flex w-full items-center gap-3 rounded-[14px] bg-brand-50 px-4 py-3.5 text-left text-sm text-brand-900 transition-transform hover:-translate-y-0.5 disabled:opacity-60"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-white text-brand-700">
          <PlayCircle className="size-[18px]" />
        </span>
        <span className="flex-1">
          <b className="block">Ver a clínica de demonstração</b>
          <small className="text-[12.5px] text-slate-600">Agenda, pacientes e prontuário fictícios</small>
        </span>
        <ArrowRight className="size-[18px]" />
      </button>
      <p className="mt-6 text-center text-sm text-slate-600">
        Ainda não tem conta?{' '}
        <Link to="/cadastro" className="font-bold text-brand-700 hover:underline">
          Cadastre sua clínica
        </Link>
      </p>
    </AuthShell>
  );
}
