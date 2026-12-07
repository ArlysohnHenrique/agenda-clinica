import { BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role } from '@prisma/client';
import { createHmac, randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AccessTokenPayload } from '../common/auth-user';
import { randomToken, sha256Hex } from '../common/crypto';
import { Env } from '../config/env';
import { EmailService } from '../email/email.service';
import { accountExistsMessage, passwordChangedMessage, resetPasswordMessage, verifyEmailMessage } from '../email/templates';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto, ResetPasswordDto } from './auth.dto';
import { LoginAttempts } from './login-attempts';
import { getDummyHash, hashPassword, verifyPassword } from './password';
import { isWithinRotationGrace } from './session-rotation';
import { DemoService } from '../demo/demo.service';

/**
 * Renovação concorrente (ex.: duas abas). Não é ataque: o navegador já recebeu
 * cookies novos pela outra requisição, então não devemos apagá-los.
 */
export class RefreshRaceException extends UnauthorizedException {}

/** Validade do link de confirmação do cadastro. */
const EMAIL_TOKEN_TTL_MS = 24 * 3_600_000;

/** Validade do link de "Esqueci minha senha". */
const RESET_TOKEN_TTL_MS = 3_600_000;

/** Resultado do cadastro: entra direto (sem confirmação de e-mail) ou aguarda a confirmação. */
export type RegisterResult = { kind: 'session'; tokens: IssuedTokens } | { kind: 'pending' };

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
  theme: true,
  bookingNeedsApproval: true,
  whatsappPhone: true,
  clinic: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

/** Usuário devolvido ao site. platformAdmin: mostra o atalho do painel da plataforma (o acesso é conferido no servidor). */
export type PublicUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }> & { platformAdmin: boolean };

@Injectable()
export class AuthService {
  /** Senhas erradas por e-mail + IP (ver LoginAttempts). */
  private readonly attempts = new LoginAttempts();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
    private readonly demo: DemoService,
    private readonly email: EmailService,
  ) {}

  /**
   * Cria uma nova clínica com o primeiro usuário (administrador).
   *
   * Com o envio de e-mail ligado, a resposta é sempre a mesma ("enviamos um link"), exista o e-mail ou não:
   * a tela de cadastro não revela quais e-mails têm conta. Quem já tem conta recebe um aviso por e-mail
   * em vez do link. A conta só entra depois de confirmar o e-mail.
   */
  async register(dto: RegisterDto, meta: RequestMeta): Promise<RegisterResult> {
    const passwordHash = await hashPassword(dto.password);
    if (!this.email.enabled) return { kind: 'session', tokens: await this.registerWithoutConfirmation(dto, passwordHash, meta) };

    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true, clinicId: true, emailVerifiedAt: true, emailTokenHash: true },
    });
    if (existing && !isPending(existing)) {
      await this.email.send(accountExistsMessage(dto.email, `${this.frontendUrl}/login`));
      return { kind: 'pending' };
    }

    // Cadastro anterior ainda não confirmado com o mesmo e-mail: vale o mais recente
    // (assim ninguém "reserva" o e-mail de outra pessoa cadastrando antes dela).
    const token = randomToken(32);
    const trial = await this.trialPlan();
    const user = await this.prisma.$transaction(async (tx) => {
      if (existing) await tx.clinic.delete({ where: { id: existing.clinicId } });
      return tx.user.create({
        data: {
          name: dto.name,
          email: dto.email,
          passwordHash,
          role: Role.ADMIN,
          emailTokenHash: sha256Hex(token),
          emailTokenExpiresAt: new Date(Date.now() + EMAIL_TOKEN_TTL_MS),
          clinic: { create: { name: dto.clinicName, ...trial } },
        },
        select: { id: true },
      });
    });
    try {
      await this.email.send(verifyEmailMessage(dto.email, dto.name, this.confirmUrl(token)));
    } catch (error) {
      // Sem o e-mail, o cadastro não tem como ser confirmado: desfaz para a pessoa tentar de novo.
      await this.prisma.clinic.deleteMany({ where: { users: { some: { id: user.id } } } });
      throw error;
    }
    return { kind: 'pending' };
  }

  /** Link do e-mail aberto: ativa a conta e já entra. */
  async verifyEmail(token: string, meta: RequestMeta): Promise<IssuedTokens> {
    const user = await this.prisma.user.findFirst({
      where: { emailTokenHash: sha256Hex(token), emailTokenExpiresAt: { gt: new Date() }, emailVerifiedAt: null },
      select: { id: true, clinicId: true },
    });
    // Uso único: só a primeira requisição consegue confirmar.
    const { count } = user
      ? await this.prisma.user.updateMany({
          where: { id: user.id, emailVerifiedAt: null },
          data: { emailVerifiedAt: new Date(), emailTokenHash: null, emailTokenExpiresAt: null },
        })
      : { count: 0 };
    if (!user || count === 0) throw new BadRequestException('Este link de confirmação é inválido ou expirou. Faça o cadastro de novo.');
    await this.audit.log({ clinicId: user.clinicId, userId: user.id, action: 'REGISTER', entity: 'Clinic', ip: meta.ip });
    return this.issueTokens(user.id, user.clinicId, meta);
  }

  /** Reenvia o link. Responde igual em qualquer caso, para não revelar quais e-mails estão cadastrados. */
  async resendVerification(email: string): Promise<void> {
    if (!this.email.enabled) return;
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, name: true, emailVerifiedAt: true, emailTokenHash: true } });
    if (!user || !isPending(user)) return;
    const token = randomToken(32);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailTokenHash: sha256Hex(token), emailTokenExpiresAt: new Date(Date.now() + EMAIL_TOKEN_TTL_MS) },
    });
    await this.email.send(verifyEmailMessage(email, user.name, this.confirmUrl(token)));
  }

  /**
   * "Esqueci minha senha": manda o link por e-mail. A resposta é igual exista o e-mail ou não.
   * Fica de fora: conta demo (senha divulgada), conta desativada e cadastro ainda não confirmado.
   */
  async forgotPassword(email: string): Promise<void> {
    if (!this.email.enabled) {
      throw new ServiceUnavailableException('A recuperação de senha por e-mail não está disponível no momento. Fale com o suporte.');
    }
    if (this.demo.isDemoEmail(email)) return;
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, active: true, emailVerifiedAt: true, emailTokenHash: true },
    });
    if (!user || !user.active || isPending(user)) return;
    const token = randomToken(32);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordResetTokenHash: sha256Hex(token), passwordResetExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
    });
    await this.email.send(resetPasswordMessage(email, user.name, `${this.frontendUrl}/nova-senha?token=${token}`));
  }

  /** Link do e-mail + senha nova: troca a senha, encerra todas as sessões e avisa o dono por e-mail. */
  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta): Promise<void> {
    const invalid = new BadRequestException('Este link para criar uma senha nova é inválido ou expirou. Peça outro.');
    const user = await this.prisma.user.findFirst({
      where: { passwordResetTokenHash: sha256Hex(dto.token), passwordResetExpiresAt: { gt: new Date() } },
      select: { id: true, clinicId: true, name: true, email: true, active: true },
    });
    if (!user || !user.active || this.demo.isDemoEmail(user.email)) throw invalid;
    const passwordHash = await hashPassword(dto.password);
    // Uso único: só a primeira requisição com este link consegue trocar a senha.
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, passwordResetTokenHash: sha256Hex(dto.token) },
      data: { passwordHash, passwordResetTokenHash: null, passwordResetExpiresAt: null, failedLogins: 0, lockedUntil: null },
    });
    if (count === 0) throw invalid;
    await this.revokeAllSessions(user.id);
    this.attempts.clearEmail(user.email);
    await this.audit.log({ clinicId: user.clinicId, userId: user.id, action: 'PASSWORD_RESET', entity: 'User', entityId: user.id, ip: meta.ip });
    await this.email.send(passwordChangedMessage(user.email, user.name, `${this.frontendUrl}/esqueci-senha`)).catch(() => undefined);
  }

  private async registerWithoutConfirmation(dto: RegisterDto, passwordHash: string, meta: RequestMeta): Promise<IssuedTokens> {
    try {
      const user = await this.prisma.user.create({
        data: {
          name: dto.name,
          email: dto.email,
          passwordHash,
          role: Role.ADMIN,
          emailVerifiedAt: new Date(),
          clinic: { create: { name: dto.clinicName, ...(await this.trialPlan()) } },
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

  private get frontendUrl(): string {
    return this.config.get('FRONTEND_URL', { infer: true });
  }

  private confirmUrl(token: string): string {
    return `${this.frontendUrl}/confirmar-email?token=${token}`;
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<IssuedTokens> {
    const invalid = new UnauthorizedException('E-mail ou senha inválidos');
    const ip = meta.ip ?? 'desconhecido';
    // A conta demo tem o login divulgado: bloqueá-la por senha errada tiraria a demo do ar.
    // Ela continua protegida pelo limite de tentativas por IP.
    const isDemo = this.demo.isDemoEmail(dto.email);
    // Checado antes de procurar o usuário: a resposta é igual exista o e-mail ou não.
    if (!isDemo && this.attempts.isLocked(dto.email, ip)) {
      throw new UnauthorizedException('Muitas tentativas com este e-mail. Aguarde 15 minutos e tente de novo.');
    }

    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) {
      await verifyPassword(await getDummyHash(), dto.password);
      this.attempts.fail(dto.email, ip);
      throw invalid;
    }

    const passwordOk = await verifyPassword(user.passwordHash, dto.password);
    if (!passwordOk || !user.active) {
      if (!passwordOk && !isDemo) this.attempts.fail(dto.email, ip);
      await this.audit.log({ clinicId: user.clinicId, userId: user.id, action: 'LOGIN_FAILED', entity: 'User', entityId: user.id, ip: meta.ip });
      throw invalid;
    }

    // Senha certa, mas o cadastro ainda não foi confirmado (só revela isso a quem sabe a senha).
    if (isPending(user)) {
      throw new ForbiddenException('Confirme seu e-mail para entrar: abra o link que enviamos na hora do cadastro.');
    }

    this.attempts.succeed(dto.email, ip);
    // Zera também o bloqueio antigo (por conta), que não é mais usado.
    if (user.failedLogins || user.lockedUntil) {
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    }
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

    // A liberação do painel da plataforma (2FA) acompanha a sessão renovada até o prazo original.
    return this.issueTokens(session.user.id, session.user.clinicId, meta, session.platformVerifiedAt);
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
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: publicUserSelect });
    const admins = this.config.get('PLATFORM_ADMIN_EMAILS', { infer: true });
    return { ...user, platformAdmin: admins.includes(user.email.toLowerCase()) };
  }

  /** Conta nova: começa no Profissional por alguns dias (teste grátis definido no painel), depois vale o Gratuito. */
  private async trialPlan(): Promise<Partial<Pick<Prisma.ClinicCreateWithoutUsersInput, 'plan' | 'planExpiresAt' | 'trialEndsAt' | 'planUpdatedAt'>>> {
    const pricing = await this.prisma.platformPricing.findUnique({ where: { id: 1 }, select: { trialDays: true } });
    const days = pricing?.trialDays ?? 7;
    if (days <= 0) return {};
    const ends = new Date(Date.now() + days * 86_400_000);
    return { plan: 'PROFESSIONAL', planExpiresAt: ends, trialEndsAt: ends, planUpdatedAt: new Date() };
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokens(userId: string, clinicId: string, meta: RequestMeta, platformVerifiedAt?: Date | null): Promise<IssuedTokens> {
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
        platformVerifiedAt: platformVerifiedAt ?? null,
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

/** Cadastro feito pela tela de cadastro e ainda não confirmado pelo link do e-mail. */
function isPending(user: { emailVerifiedAt: Date | null; emailTokenHash: string | null }): boolean {
  return !user.emailVerifiedAt && !!user.emailTokenHash;
}
