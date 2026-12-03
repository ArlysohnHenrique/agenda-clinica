import { Role } from '@prisma/client';

/** Usuário autenticado, anexado à requisição pelo AuthGuard. */
export interface AuthUser {
  id: string;
  clinicId: string;
  role: Role;
}

/** Conteúdo do token de acesso. */
export interface AccessTokenPayload {
  sub: string;
  clinicId: string;
  /** Sessão de origem: se for encerrada, o token de acesso deixa de valer na hora. */
  sid: string;
}
