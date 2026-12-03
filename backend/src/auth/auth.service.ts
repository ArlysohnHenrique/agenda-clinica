import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role } from '@prisma/client';
import { createHmac, randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AccessTokenPayload } from '../common/auth-user';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto } from './auth.dto';
import { getDummyHash, hashPassword, verifyPassword } from './password';
import { isWithinRotationGrace } from './session-rotation';
import { DemoService } from '../demo/demo.service';

/**
 * Renovação concorrente (ex.: duas abas). Não é ataque: o navegador já recebeu
 * cookies novos pela outra requisição, então não devemos apagá-los.
 */
export class RefreshRaceException extends UnauthorizedException {}

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

export interface IssuedTokens {
  userId: string;
  accessToken: string;
  refreshToken: string;
  accessMaxAgeMs: number;
  refreshMaxAgeMs: number;
}

const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  specialty: true,
  color: true,
  clinic: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
    private readonly demo: DemoService,
  ) {}

  /** Cria uma nova clínica com o primeiro usuário (administrador). */
  async register(dto: RegisterDto, meta: RequestMeta): Promise<IssuedTokens> {
    const passwordHash = await hashPassword(dto.password);
    try {
      const user = await this.prisma.user.create({
        data: {
          name: dto.name,
          email: dto.email,
          passwordHash,
          role: Role.ADMIN,
          clinic: { create: { name: dto.clinicName } },
        },
        select: { id: true, clinicId: true },
      });
      await this.audit.log({ clinicId: user.clinicId, userId: user.id, action: 'REGISTER', entity: 'Clinic', ip: meta.ip });
      return this.issueTokens(user.id, user.clinicId, meta);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Não foi possível concluir o cadastro com este e-mail');
      }
      throw error;
    }
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<IssuedTokens> {
    const invalid = new UnauthorizedException('E-mail ou senha inválidos');
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });

    if (!user) {
      await verifyPassword(await getDummyHash(), dto.password);
      throw invalid;
    }
    // A conta demo tem o login divulgado: bloqueá-la por senha errada tiraria a demo do ar.
    // Ela continua protegida pelo limite de tentativas por IP.
    const isDemo = this.demo.isDemoEmail(user.email);
    if (!isDemo && user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException('Conta bloqueada temporariamente por excesso de tentativas. Tente mais tarde.');
    }

    const passwordOk = await verifyPassword(user.passwordHash, dto.password);
    if (!passwordOk || !user.active) {
      if (!passwordOk && !isDemo) await this.registerFailedLogin(user.id, user.failedLogins);
      await this.audit.log({ clinicId: user.clinicId, userId: user.id, action: 'LOGIN_FAILED', entity: 'User', entityId: user.id, ip: meta.ip });
      throw invalid;
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    await this.audit.log({ clinicId: user.clinicId, userId: user.id, action: 'LOGIN', entity: 'User', entityId: user.id, ip: meta.ip });
    return this.issueTokens(user.id, user.clinicId, meta);
  }

  /**
   * Troca o refresh token por um novo (rotação).
   * - Token renovado há poucos segundos (outra aba, requisições simultâneas): recusa sem punir.
   * - Token renovado há mais tempo sendo reapresentado: sinal de roubo, todas as sessões
   *   do usuário são encerradas.
   */
  async refresh(refreshToken: string | undefined, meta: RequestMeta): Promise<IssuedTokens> {
    if (!refreshToken) throw new UnauthorizedException();

    const session = await this.prisma.session.findUnique({
      where: { tokenHash: this.hashToken(refreshToken) },
      include: { user: { select: { id: true, clinicId: true, active: true } } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.active) {
      throw new UnauthorizedException();
    }

    if (session.rotatedAt) {
      if (isWithinRotationGrace(session.rotatedAt)) throw new RefreshRaceException();
      await this.revokeAllSessions(session.userId);
      await this.audit.log({
        clinicId: session.user.clinicId,
        userId: session.userId,
        action: 'REFRESH_REUSE_DETECTED',
        entity: 'Session',
        entityId: session.id,
        ip: meta.ip,
      });
      throw new UnauthorizedException();
    }

    // updateMany com rotatedAt: null garante que só UMA requisição consiga rotacionar esta sessão.
    const { count } = await this.prisma.session.updateMany({
      where: { id: session.id, rotatedAt: null },
      data: { rotatedAt: new Date() },
    });
    if (count === 0) throw new RefreshRaceException();

    return this.issueTokens(session.user.id, session.user.clinicId, meta);
  }

  /** Encerra a sessão atual. Também invalida o token de acesso dela (ver AuthGuard). */
  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.session.updateMany({
      where: { tokenHash: this.hashToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async me(userId: string): Promise<PublicUser> {
    return this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: publicUserSelect });
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async registerFailedLogin(userId: string, currentFails: number): Promise<void> {
    const fails = currentFails + 1;
    const shouldLock = fails >= MAX_FAILED_LOGINS;
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        failedLogins: shouldLock ? 0 : fails,
        lockedUntil: shouldLock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : undefined,
      },
    });
  }

  private async issueTokens(userId: string, clinicId: string, meta: RequestMeta): Promise<IssuedTokens> {
    const accessMinutes = this.config.get('ACCESS_TOKEN_TTL_MINUTES', { infer: true });
    const refreshDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    const accessMaxAgeMs = accessMinutes * 60_000;
    const refreshMaxAgeMs = refreshDays * 24 * 60 * 60_000;

    // Refresh token opaco e aleatório; no banco fica só o HMAC dele.
    const refreshToken = randomBytes(48).toString('base64url');
    const session = await this.prisma.session.create({
      data: {
        userId,
        tokenHash: this.hashToken(refreshToken),
        expiresAt: new Date(Date.now() + refreshMaxAgeMs),
        ip: meta.ip?.slice(0, 64),
        userAgent: meta.userAgent?.slice(0, 255),
      },
      select: { id: true },
    });

    const payload: AccessTokenPayload = { sub: userId, clinicId, sid: session.id };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
      expiresIn: accessMinutes * 60,
      algorithm: 'HS256',
    });

    return { userId, accessToken, refreshToken, accessMaxAgeMs, refreshMaxAgeMs };
  }

  private hashToken(token: string): string {
    return createHmac('sha256', this.config.get('JWT_REFRESH_SECRET', { infer: true })).update(token).digest('hex');
  }
}
