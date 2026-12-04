import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import type { Me } from '@/types';
import { AuthShell } from './AuthShell';

/** Aberta pelo link do e-mail de confirmação do cadastro: ativa a conta e já entra. */
export function ConfirmEmailPage() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  // O link é de uso único: garante uma só chamada (o modo estrito do React monta a tela duas vezes).
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = params.get('token') ?? '';
    api
      .post<Me>('/auth/verify-email', { token })
      .then((user) => {
        setUser(user);
        toast.success('E-mail confirmado! Bem-vindo.');
        navigate('/', { replace: true });
      })
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Não foi possível confirmar o e-mail agora. Tente de novo.'));
  }, [params, setUser, navigate]);

  return (
    <AuthShell title="Confirmação de e-mail" subtitle="Ativando sua clínica.">
      {error ? (
        <div className="space-y-4 text-sm text-slate-600">
          <p className="rounded-xl bg-amber-50 p-3 text-amber-800">{error}</p>
          <p>
            Se você já confirmou, é só{' '}
            <Link to="/login" className="font-medium text-brand-700 hover:underline">
              entrar
            </Link>
            . Se o link venceu,{' '}
            <Link to="/cadastro" className="font-medium text-brand-700 hover:underline">
              faça o cadastro de novo
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Spinner className="size-5 text-brand-600" /> Confirmando seu e-mail…
        </div>
      )}
    </AuthShell>
  );
}
