import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, setSessionExpiredHandler } from '@/lib/api';
import type { Me, Role } from '@/types';

interface AuthContextValue {
  user: Me | null;
  isLoading: boolean;
  setUser: (user: Me) => void;
  logout: () => Promise<void>;
  hasRole: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);
export const ME_KEY = ['auth', 'me'] as const;
/** Telas para quem não está logado: a checagem inicial de sessão (401) não deve tirar o usuário delas. */
const GUEST_PATHS = new Set(['/login', '/cadastro', '/confirmar-email', '/esqueci-senha', '/nova-senha']);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api.get<Me>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  const clearSession = useCallback(() => {
    // Remove todos os dados em cache: nada da sessão anterior fica na memória.
    queryClient.clear();
    queryClient.setQueryData(ME_KEY, null);
  }, [queryClient]);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      // Só limpa se havia alguém logado. Na checagem inicial (/auth/me ainda em andamento),
      // limpar o cache faria a checagem recomeçar e repetir o 401 sem fim.
      const hadUser = !!queryClient.getQueryData(ME_KEY);
      if (hadUser) clearSession();
      // Quem já está numa tela de visitante (login, cadastro) fica nela. Visitante novo no
      // endereço principal vai para a apresentação (quem cuida disso é o RequireAuth).
      const path = window.location.pathname;
      if (!GUEST_PATHS.has(path) && (hadUser || path !== '/')) navigate('/login', { replace: true });
    });
  }, [clearSession, navigate, queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: data ?? null,
      isLoading,
      setUser: (user) => queryClient.setQueryData(ME_KEY, user),
      logout: async () => {
        try {
          await api.post('/auth/logout');
        } finally {
          clearSession();
          navigate('/login', { replace: true });
        }
      },
      hasRole: (...roles) => !!data && roles.includes(data.role),
    }),
    [data, isLoading, queryClient, clearSession, navigate],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth precisa estar dentro de <AuthProvider>');
  return context;
}
