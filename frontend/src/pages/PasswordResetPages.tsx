import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { api, ApiError } from '@/lib/api';
import { passwordSchema } from '@/lib/validation';
import { AuthShell } from './AuthShell';

const backToLogin = (
  <p className="mt-6 text-center text-sm text-slate-600">
    Lembrou a senha?{' '}
    <Link to="/login" className="font-bold text-brand-700 hover:underline">
      Entrar
    </Link>
  </p>
);

const forgotSchema = z.object({ email: z.string().trim().email('Informe um e-mail válido') });
type ForgotData = z.infer<typeof forgotSchema>;

/** /esqueci-senha: pede o link por e-mail. A resposta é a mesma exista o e-mail ou não. */
export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotData>({ resolver: zodResolver(forgotSchema) });

  const onSubmit = async (data: ForgotData) => {
    try {
      await api.post('/auth/forgot-password', { email: data.email.trim() });
      setSentTo(data.email.trim());
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Não foi possível enviar agora. Tente de novo.');
    }
  };

  if (sentTo) {
    return (
      <AuthShell title="Confira seu e-mail" subtitle="Se houver uma conta com este e-mail, o link já está a caminho.">
        <div className="space-y-4 text-sm text-slate-600">
          <MailCheck className="size-10 text-brand-600" />
          <p>
            Se <strong className="text-slate-900">{sentTo}</strong> tiver uma conta, enviamos um link para criar uma senha nova. Ele vale 1 hora e só pode ser
            usado uma vez.
          </p>
          <p>Não chegou? Confira a caixa de spam ou peça de novo daqui a alguns minutos.</p>
          <Button variant="secondary" className="w-full" onClick={() => setSentTo(null)}>
            Pedir de novo
          </Button>
        </div>
        {backToLogin}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Esqueceu a senha?" subtitle="Informe o e-mail da sua conta e enviaremos um link para criar uma senha nova.">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Input label="E-mail" type="email" autoComplete="email" autoFocus error={errors.email?.message} {...register('email')} />
        <Button type="submit" className="h-12 w-full" loading={isSubmitting}>
          Enviar link
        </Button>
      </form>
      {backToLogin}
    </AuthShell>
  );
}

const newSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((data) => data.password === data.confirm, { path: ['confirm'], message: 'As senhas não conferem' });
type NewData = z.infer<typeof newSchema>;

/** /nova-senha?token=...: aberta pelo link do e-mail. Troca a senha e manda para o login. */
export function NewPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Guarda o token e tira da barra de endereço (não fica no histórico nem vaza para outros sites).
  const [token] = useState(() => {
    const value = params.get('token') ?? '';
    if (value) window.history.replaceState(null, '', window.location.pathname);
    return value;
  });
  const [linkError, setLinkError] = useState<string | null>(token ? null : 'Este link está incompleto. Abra de novo o link do e-mail ou peça outro.');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<NewData>({ resolver: zodResolver(newSchema) });

  const onSubmit = async (data: NewData) => {
    try {
      await api.post('/auth/reset-password', { token, password: data.password });
      toast.success('Senha alterada! Entre com a senha nova.');
      navigate('/login', { replace: true });
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Não foi possível trocar a senha agora. Tente de novo.';
      // Link vencido, já usado ou adulterado: mostra a tela para pedir outro (erro de senha fica no aviso).
      if (error instanceof ApiError && /link/i.test(error.message)) setLinkError(message);
      else toast.error(message);
    }
  };

  if (linkError) {
    return (
      <AuthShell title="Link inválido" subtitle="Não foi possível usar este link.">
        <div className="space-y-4 text-sm text-slate-600">
          <p className="rounded-xl bg-amber-50 p-3 text-amber-800">{linkError}</p>
          <Button className="h-12 w-full" onClick={() => navigate('/esqueci-senha')}>
            Pedir um link novo
          </Button>
        </div>
        {backToLogin}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Crie uma senha nova" subtitle="Depois de salvar, todas as sessões abertas da sua conta serão encerradas.">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <KeyRound className="size-8 text-brand-600" />
        <Input label="Senha nova" type="password" autoComplete="new-password" autoFocus error={errors.password?.message} {...register('password')} />
        <Input label="Repita a senha nova" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
        <Button type="submit" className="h-12 w-full" loading={isSubmitting}>
          Salvar senha nova
        </Button>
      </form>
      {backToLogin}
    </AuthShell>
  );
}
