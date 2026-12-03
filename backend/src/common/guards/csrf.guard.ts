import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Proteção CSRF em camadas, somada aos cookies SameSite=Strict:
 * toda requisição que altera dados precisa do cabeçalho X-Requested-With.
 * Um site malicioso não consegue enviar esse cabeçalho sem passar pelo CORS,
 * que só aceita a origem do nosso frontend.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;

    if (request.get('x-requested-with') !== 'XMLHttpRequest') {
      throw new ForbiddenException('Requisição bloqueada');
    }
    return true;
  }
}
