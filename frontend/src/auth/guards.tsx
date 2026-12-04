import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Spinner } from '@/components/ui/Spinner';
import type { Role } from '@/types';
import { useAuth } from './AuthContext';

/** Só deixa passar usuários logados. */
export function RequireAuth() {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <FullScreenLoader />;
  // Visitante no endereço principal vê a apresentação; nas demais telas, o login.
  if (!user && location.pathname === '/') return <Navigate to="/conheca" replace />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Só deixa passar quem NÃO está logado (telas de login e cadastro). */
export function RequireGuest() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <FullScreenLoader />;
  if (user) return <Navigate to="/" replace />;
  return <Outlet />;
}

/**
 * Esconde telas por papel. Isto é só conforto visual: quem garante a permissão é o backend.
 */
export function RequireRole({ roles }: { roles: Role[] }) {
  const { hasRole } = useAuth();
  return hasRole(...roles) ? <Outlet /> : <Navigate to="/" replace />;
}

function FullScreenLoader() {
  return (
    <div className="grid min-h-screen place-items-center">
      <Spinner className="size-8 text-brand-600" />
    </div>
  );
}
