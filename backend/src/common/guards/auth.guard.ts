import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessTokenPayload, AuthUser } from '../auth-user';
import { ACCESS_COOKIE } from '../cookies';
import { IS_PUBLIC_KEY } from '../decorators';
import { Env } from '../../config/env';
import { isWithinRotationGrace } from '../../auth/session-rotation';

/**
 * Guard global: toda rota exige um token de acesso válido, exceto as marcadas com @Public().
 * O token vem de um cookie httpOnly (inacessível a JavaScript, protege contra roubo via XSS).
 * A sessão, o papel e o status do usuário são conferidos no banco a cada requisição:
 * logout, troca de senha, desativação ou mudança de papel valem na hora.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token: unknown = request.cookies?.[ACCESS_COOKIE];
    if (typeof token !== 'string' || token.length === 0) {
      throw new UnauthorizedException();
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
        algorithms: ['HS256'],
      });
    } catch {
      throw new UnauthorizedException();
    }
    if (typeof payload.sid !== 'string' || typeof payload.sub !== 'string') {
      throw new UnauthorizedException();
    }

    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      select: {
        revokedAt: true,
        rotatedAt: true,
        expiresAt: true,
        user: { select: { id: true, clinicId: true, role: true, active: true } },
      },
    });
    const user = session?.user;
    if (
      !session ||
      !user ||
      session.expiresAt <= new Date() ||
      session.revokedAt ||
      (session.rotatedAt && !isWithinRotationGrace(session.rotatedAt)) ||
      !user.active ||
      user.id !== payload.sub ||
      user.clinicId !== payload.clinicId
    ) {
      throw new UnauthorizedException();
    }

    request.user = { id: user.id, clinicId: user.clinicId, role: user.role, sessionId: payload.sid };
    return true;
  }
}
