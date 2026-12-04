import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException, SetMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthUser } from '../common/auth-user';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

/** Tempo que o painel fica liberado depois do código de 2FA. */
export const PLATFORM_UNLOCK_MS = 30 * 60_000;

const ALLOW_LOCKED = 'platformAllowLocked';
/** Rota do painel que funciona antes do código de 2FA (situação, ativar e conferir o código). */
export const AllowLocked = () => SetMetadata(ALLOW_LOCKED, true);

export type PlatformRequest = Request & { user: AuthUser; platformEmail?: string };

/**
 * Painel da plataforma: só e-mails da lista PLATFORM_ADMIN_EMAILS (definida no Railway, nunca pelo painel),
 * e só depois do código de 2FA nesta sessão. Para quem não está na lista, o painel "não existe" (404).
 */
@Injectable()
export class PlatformGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PlatformRequest>();
    const actor = request.user;
    const admins = this.config.get('PLATFORM_ADMIN_EMAILS', { infer: true });
    if (!actor?.sessionId || admins.length === 0) throw new NotFoundException();

    const user = await this.prisma.user.findUnique({ where: { id: actor.id }, select: { email: true, totpEnabledAt: true } });
    if (!user || !admins.includes(user.email.toLowerCase())) throw new NotFoundException();
    request.platformEmail = user.email;

    const allowLocked = this.reflector.getAllAndOverride<boolean>(ALLOW_LOCKED, [context.getHandler(), context.getClass()]);
    if (allowLocked) return true;

    const session = await this.prisma.session.findUnique({ where: { id: actor.sessionId }, select: { platformVerifiedAt: true } });
    const verifiedAt = session?.platformVerifiedAt?.getTime() ?? 0;
    if (!user.totpEnabledAt || Date.now() - verifiedAt > PLATFORM_UNLOCK_MS) {
      throw new ForbiddenException('Digite o código de verificação para usar o painel');
    }
    return true;
  }
}
