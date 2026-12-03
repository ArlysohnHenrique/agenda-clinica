import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { SKIP_CSRF_KEY } from '../decorators';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Proteção CSRF em camadas, somada aos cookies SameSite=Strict:
 * toda requisição que altera dados precisa do cabeçalho X-Requested-With.
 * Um site malicioso não consegue enviar esse cabeçalho sem passar pelo CORS,
 * que só aceita a origem do nosso frontend.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;
    if (this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [context.getHandler(), context.getClass()])) return true;

    if (request.get('x-requested-with') !== 'XMLHttpRequest') {
      throw new ForbiddenException('Requisição bloqueada');
    }
    return true;
  }
}
