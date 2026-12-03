import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { AuthUser } from './auth-user';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';

/** Libera a rota de autenticação (ex.: login). Por padrão TODAS as rotas exigem login. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Restringe a rota aos papéis informados. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Injeta o usuário autenticado no handler. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const request = ctx.switchToHttp().getRequest<Request & { user: AuthUser }>();
  return request.user;
});

export const SKIP_CSRF_KEY = 'skipCsrf';

/**
 * Dispensa o cabeçalho anti-CSRF. Só para avisos de servidor para servidor (webhook),
 * que não usam cookie de login e são conferidos de outra forma.
 */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);
