import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { api, ApiError } from '@/lib/api';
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
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const onSubmit = async (data: FormData) => {
    try {
      const payload = { clinicName: data.clinicName, name: data.name, email: data.email, password: data.password };
      const user = await api.post<Me>('/auth/register', payload);
      setUser(user);
      toast.success('Clínica criada! Bem-vindo.');
      navigate('/', { replace: true });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Não foi possível concluir o cadastro');
    }
  };

  return (
    <AuthShell title="Cadastre sua clínica" subtitle="Você será o administrador e poderá convidar sua equipe.">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Input label="Nome da clínica" autoFocus error={errors.clinicName?.message} {...register('clinicName')} />
        <Input label="Seu nome" autoComplete="name" error={errors.name?.message} {...register('name')} />
        <Input label="E-mail" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <Input
          label="Senha"
          type="password"
          autoComplete="new-password"
          hint="Mínimo de 10 caracteres, com letras e números"
          error={errors.password?.message}
          {...register('password')}
        />
        <Input label="Confirme a senha" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
        <Button type="submit" className="w-full" loading={isSubmitting}>
          Criar conta
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        Já tem conta?{' '}
        <Link to="/login" className="font-medium text-brand-700 hover:underline">
          Entrar
        </Link>
      </p>
    </AuthShell>
  );
}
