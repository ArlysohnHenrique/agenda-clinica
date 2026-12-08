import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Plan, Prisma } from '@prisma/client';
import { hkdfSync } from 'node:crypto';
import { AuthUser } from '../common/auth-user';
import { decryptText, encryptText } from '../common/crypto';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { BillingService } from '../billing/billing.service';
import { effectivePlan } from '../billing/plans';
import { ClinicsQuery, UpdatePlanDto, UpdatePricingDto, WaMessagesQuery } from './platform.dto';
import { PLATFORM_UNLOCK_MS } from './platform.guard';
import { generateTotpSecret, totpUri, verifyTotp } from './totp';
import { WaConnectionService } from '../whatsapp/wa-connection.service';
import { WaOutboxService } from '../whatsapp/wa-outbox.service';
import { WaTemplatesService } from '../whatsapp/wa-templates.service';
import { EmailService } from '../email/email.service';
import { platformSecurityAlertMessage } from '../email/templates';
import { BackupService } from './backup.service';

const DAY_MS = 86_400_000;
/** Mensagens do WhatsApp por página no painel. */
const WA_PAGE = 50;
/** A limpeza manual da fila guarda os últimos 7 dias. */
const WA_KEEP_DAYS = 7;
const PLANS: Plan[] = ['FREE', 'PROFESSIONAL', 'CLINIC'];

export interface Actor {
  user: AuthUser;
  email: string;
  ip?: string;
}

/**
 * Painel da plataforma (dona do sistema): relatórios, planos, configurações e governança.
 * Nunca devolve dados de pacientes, só números agregados: pela LGPD, a clínica é a controladora
 * desses dados e a plataforma só os opera.
 */
@Injectable()
export class PlatformService {
  private readonly totpKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<Env, true>,
    private readonly billing: BillingService,
    private readonly waConnection: WaConnectionService,
    private readonly waOutbox: WaOutboxService,
    private readonly waTemplates: WaTemplatesService,
    private readonly backups: BackupService,
    private readonly email: EmailService,
  ) {
    const recordsKey = Buffer.from(config.get('RECORDS_ENCRYPTION_KEY', { infer: true }), 'base64');
    this.totpKey = Buffer.from(hkdfSync('sha256', recordsKey, Buffer.alloc(0), 'platform-totp', 32));
  }

  // ---------------------------------------------------------------- acesso (2FA)

  async status(actor: Actor) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.user.id }, select: { name: true, totpEnabledAt: true } });
    const session = await this.prisma.session.findUnique({ where: { id: actor.user.sessionId }, select: { platformVerifiedAt: true } });
    const until = session?.platformVerifiedAt ? session.platformVerifiedAt.getTime() + PLATFORM_UNLOCK_MS : 0;
    return {
      name: user.name,
      email: actor.email,
      totpEnabled: !!user.totpEnabledAt,
      unlockedUntil: user.totpEnabledAt && until > Date.now() ? new Date(until).toISOString() : null,
    };
  }

  /** Primeiro acesso: gera o segredo para o app autenticador (só vale depois de confirmado com um código). */
  async setupTotp(actor: Actor) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.user.id }, select: { totpEnabledAt: true } });
    if (user.totpEnabledAt) throw new ConflictException('A verificação em duas etapas já está ativa');
    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: actor.user.id },
      data: { totpSecretEnc: encryptText(secret, this.totpKey), totpLastStep: null },
    });
    return { secret, uri: totpUri(secret, actor.email, 'SensPsi') };
  }

  async enableTotp(actor: Actor, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.user.id },
      select: { totpEnabledAt: true, totpSecretEnc: true },
    });
    if (user.totpEnabledAt) throw new ConflictException('A verificação em duas etapas já está ativa');
    if (!user.totpSecretEnc) throw new BadRequestException('Gere o QR code primeiro');
    const step = verifyTotp(decryptText(user.totpSecretEnc, this.totpKey), code, null);
    if (step === null) {
      await this.log(actor, 'ENABLE_2FA_FAILED');
      throw new BadRequestException('Código incorreto. Confira o horário do celular e tente de novo.');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: actor.user.id }, data: { totpEnabledAt: new Date(), totpLastStep: step } }),
      this.prisma.session.update({ where: { id: actor.user.sessionId }, data: { platformVerifiedAt: new Date() } }),
    ]);
    await this.log(actor, 'ENABLE_2FA');
    return this.status(actor);
  }

  async unlock(actor: Actor, code: string) {
    await this.confirmCode(actor, code, 'UNLOCK_FAILED');
    await this.prisma.session.update({ where: { id: actor.user.sessionId }, data: { platformVerifiedAt: new Date() } });
    await this.log(actor, 'UNLOCK');
    return this.status(actor);
  }

  /**
   * Confere um código novo do autenticador (o mesmo código não vale duas vezes). Usado para liberar o painel
   * e, de novo, antes das ações mais sensíveis (ver a chave do prontuário, baixar o backup).
   */
  async confirmCode(actor: Actor, code: string, failAction: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.user.id },
      select: { totpEnabledAt: true, totpSecretEnc: true, totpLastStep: true },
    });
    if (!user.totpEnabledAt || !user.totpSecretEnc) throw new BadRequestException('Ative a verificação em duas etapas primeiro');
    const step = verifyTotp(decryptText(user.totpSecretEnc, this.totpKey), code, user.totpLastStep);
    if (step === null) {
      await this.log(actor, failAction);
      throw new BadRequestException('Código incorreto ou já usado. Espere o próximo código do aplicativo.');
    }
    // updateMany com a condição do último passo: dois envios do mesmo código ao mesmo tempo não passam juntos.
    const { count } = await this.prisma.user.updateMany({
      where: { id: actor.user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    if (count === 0) throw new BadRequestException('Código incorreto ou já usado. Espere o próximo código do aplicativo.');
  }

  // ---------------------------------------------------------------- backups e chave do prontuário

  async backupsOverview() {
    const [lastDownload, lastKeyView] = await Promise.all([
      this.prisma.platformAuditLog.findFirst({ where: { action: 'BACKUP_DOWNLOAD' }, orderBy: { createdAt: 'desc' }, select: { email: true, createdAt: true, detail: true } }),
      this.prisma.platformAuditLog.findFirst({ where: { action: 'KEY_REVEAL' }, orderBy: { createdAt: 'desc' }, select: { email: true, createdAt: true } }),
    ]);
    const history = await this.prisma.platformAuditLog.findMany({
      where: { action: { in: ['BACKUP_DOWNLOAD', 'BACKUP_FAILED', 'RAILWAY_BACKUP', 'KEY_REVEAL', 'DRIVE_CONNECT', 'DRIVE_DISCONNECT', 'DRIVE_PASSWORD', 'DRIVE_BACKUP', 'DRIVE_BACKUP_FAILED'] } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, email: true, action: true, detail: true, createdAt: true },
    });
    return { keyFingerprint: this.backups.keyFingerprint(), lastDownload, lastKeyView, history };
  }

  async revealRecordsKey(actor: Actor, code: string) {
    await this.confirmCode(actor, code, 'KEY_REVEAL_FAILED');
    await this.log(actor, 'KEY_REVEAL');
    await this.alertAdmins(actor, 'A chave de criptografia dos prontuários foi exibida no painel');
    return { key: this.backups.recordsKey(), fingerprint: this.backups.keyFingerprint() };
  }

  /** Confere o código e gera o arquivo; quem chama envia e apaga o arquivo. */
  async createBackup(actor: Actor, code: string, password: string) {
    await this.confirmCode(actor, code, 'BACKUP_FAILED');
    const started = Date.now();
    try {
      const file = await this.backups.createBackupFile(password);
      const mb = (file.bytes / 1024 / 1024).toFixed(2);
      await this.log(actor, 'BACKUP_DOWNLOAD', undefined, `${mb} MB · ${file.rows} registros · ${file.tables} tabelas · ${((Date.now() - started) / 1000).toFixed(1)} s`);
      await this.alertAdmins(actor, 'Um backup completo do banco foi baixado pelo painel');
      return file;
    } catch (error) {
      await this.log(actor, 'BACKUP_FAILED', undefined, (error as Error).message);
      throw error;
    }
  }

  railwayBackups() {
    return this.backups.railwayStatus();
  }

  async createRailwayBackup(actor: Actor) {
    await this.backups.railwayCreateBackup();
    await this.log(actor, 'RAILWAY_BACKUP');
  }

  /** Aviso por e-mail a todos os administradores (falha no envio não impede a ação, que já ficou na trilha). */
  private async alertAdmins(actor: Actor, what: string): Promise<void> {
    if (!this.email.enabled) return;
    const now = new Date();
    for (const to of this.config.get('PLATFORM_ADMIN_EMAILS', { infer: true })) {
      await this.email.send(platformSecurityAlertMessage(to, what, actor.email, actor.ip, now)).catch(() => undefined);
    }
  }

  async lock(actor: Actor) {
    await this.prisma.session.update({ where: { id: actor.user.sessionId }, data: { platformVerifiedAt: null } });
    await this.log(actor, 'LOCK');
  }

  /** Administradores da plataforma (lista do Railway) e a situação de cada um. */
  async admins() {
    const emails = this.config.get('PLATFORM_ADMIN_EMAILS', { infer: true });
    const users = await this.prisma.user.findMany({
      where: { email: { in: emails, mode: 'insensitive' } },
      select: { id: true, name: true, email: true, totpEnabledAt: true, active: true },
    });
    const lastUnlock = await this.prisma.platformAuditLog.groupBy({
      by: ['email'],
      where: { action: { in: ['UNLOCK', 'ENABLE_2FA'] } },
      _max: { createdAt: true },
    });
    return emails.map((email) => {
      const user = users.find((u) => u.email.toLowerCase() === email);
      const last = lastUnlock.find((l) => l.email.toLowerCase() === email)?._max.createdAt ?? null;
      return {
        email,
        userId: user?.id ?? null,
        name: user?.name ?? null,
        hasAccount: !!user,
        active: user?.active ?? false,
        totpEnabled: !!user?.totpEnabledAt,
        lastAccessAt: last?.toISOString() ?? null,
      };
    });
  }

  /** Celular perdido: outro administrador desliga o 2FA da pessoa, que configura de novo no próximo acesso. */
  async resetTotp(actor: Actor, userId: string) {
    if (userId === actor.user.id) throw new ForbiddenException('Peça para o outro administrador redefinir o seu');
    const target = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    const emails = this.config.get('PLATFORM_ADMIN_EMAILS', { infer: true });
    if (!target || !emails.includes(target.email.toLowerCase())) throw new NotFoundException('Administrador não encontrado');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null } }),
      this.prisma.session.updateMany({ where: { userId }, data: { platformVerifiedAt: null } }),
    ]);
    await this.log(actor, 'RESET_2FA', target.email);
  }

  // ---------------------------------------------------------------- relatórios

  async overview() {
    const now = Date.now();
    const since30 = new Date(now - 30 * DAY_MS);
    const in7 = new Date(now + 7 * DAY_MS);
    const yearAgo = new Date(new Date(now).getFullYear() - 1, new Date(now).getMonth() + 1, 1);
    // Demonstração e cadastros marcados como teste ficam fora dos números.
    const { demo, test } = await this.hiddenClinics();
    const demoClinicIds = [...demo, ...test];
    const realClinic = { id: { notIn: demoClinicIds } };

    const [
      clinics,
      clinics30,
      users,
      professionals,
      patients,
      appointments,
      appointments30,
      online30,
      activeClinics,
      plans,
      expiring,
      paid30,
      paidTotal,
      mpConnected,
      googleUsers,
      bookingOn,
      remindersOn,
      signups,
      subs30,
      subsTotal,
    ] = await Promise.all([
      this.prisma.clinic.count({ where: realClinic }),
      this.prisma.clinic.count({ where: { ...realClinic, createdAt: { gte: since30 } } }),
      this.prisma.user.count({ where: { active: true, clinicId: { notIn: demoClinicIds } } }),
      this.prisma.user.count({ where: { active: true, role: { in: ['ADMIN', 'PROFESSIONAL'] }, clinicId: { notIn: demoClinicIds } } }),
      this.prisma.patient.count({ where: { anonymizedAt: null, clinicId: { notIn: demoClinicIds } } }),
      this.prisma.appointment.count({ where: { clinicId: { notIn: demoClinicIds } } }),
      this.prisma.appointment.count({ where: { clinicId: { notIn: demoClinicIds }, createdAt: { gte: since30 } } }),
      this.prisma.appointment.count({ where: { clinicId: { notIn: demoClinicIds }, source: 'ONLINE', createdAt: { gte: since30 } } }),
      this.prisma.appointment.groupBy({ by: ['clinicId'], where: { clinicId: { notIn: demoClinicIds }, createdAt: { gte: since30 } } }),
      this.prisma.clinic.findMany({ where: realClinic, select: { plan: true, planExpiresAt: true } }),
      this.prisma.clinic.count({ where: { ...realClinic, plan: { not: 'FREE' }, planExpiresAt: { gte: new Date(now), lte: in7 } } }),
      this.prisma.payment.aggregate({ where: { clinicId: { notIn: demoClinicIds }, status: 'PAID', paidAt: { gte: since30 } }, _sum: { paidCents: true }, _count: true }),
      this.prisma.payment.aggregate({ where: { clinicId: { notIn: demoClinicIds }, status: 'PAID' }, _sum: { paidCents: true }, _count: true }),
      this.prisma.clinic.count({ where: { ...realClinic, mpAccessTokenEnc: { not: null } } }),
      this.prisma.user.count({ where: { clinicId: { notIn: demoClinicIds }, googleRefreshTokenEnc: { not: null } } }),
      this.prisma.clinic.count({ where: { ...realClinic, onlineBookingEnabled: true } }),
      this.prisma.clinic.count({ where: { ...realClinic, remindersEnabled: true } }),
      this.prisma.clinic.findMany({ where: { ...realClinic, createdAt: { gte: yearAgo } }, select: { createdAt: true } }),
      this.prisma.subscriptionCharge.aggregate({ where: { clinicId: { notIn: demoClinicIds }, status: 'PAID', paidAt: { gte: since30 } }, _sum: { paidCents: true, refundedCents: true }, _count: true }),
      this.prisma.subscriptionCharge.aggregate({ where: { clinicId: { notIn: demoClinicIds }, status: 'PAID' }, _sum: { paidCents: true, refundedCents: true }, _count: true }),
    ]);
    // Plano que vale agora (pago e vencido conta como Gratuito)
    const planCount = (plan: Plan) => plans.filter((c) => effectivePlan(c) === plan).length;

    // Cadastros por mês (últimos 12 meses, incluindo o atual)
    const months: { month: string; clinics: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(new Date(now).getFullYear(), new Date(now).getMonth() - i, 1);
      months.push({ month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, clinics: 0 });
    }
    for (const { createdAt } of signups) {
      const key = `${createdAt.getFullYear()}-${String(createdAt.getMonth() + 1).padStart(2, '0')}`;
      const row = months.find((m) => m.month === key);
      if (row) row.clinics++;
    }

    return {
      clinics,
      clinicsLast30: clinics30,
      activeClinicsLast30: activeClinics.length,
      users,
      professionals,
      patients,
      appointments,
      appointmentsLast30: appointments30,
      onlineBookingsLast30: online30,
      plans: PLANS.map((plan) => ({ plan, clinics: planCount(plan) })),
      subscriptions: {
        active: plans.filter((c) => effectivePlan(c) !== 'FREE').length,
        // Reembolsadas por inteiro saem (status REFUNDED); devoluções parciais são descontadas.
        last30: { count: subs30._count, cents: (subs30._sum.paidCents ?? 0) - (subs30._sum.refundedCents ?? 0) },
        total: { count: subsTotal._count, cents: (subsTotal._sum.paidCents ?? 0) - (subsTotal._sum.refundedCents ?? 0) },
      },
      plansExpiringIn7Days: expiring,
      payments: {
        last30: { count: paid30._count, cents: paid30._sum.paidCents ?? 0 },
        total: { count: paidTotal._count, cents: paidTotal._sum.paidCents ?? 0 },
      },
      integrations: { mercadoPago: mpConnected, google: googleUsers, onlineBooking: bookingOn, reminders: remindersOn },
      signupsByMonth: months,
      hiddenClinics: { demo: demo.length, test: test.length },
    };
  }

  async clinics(query: ClinicsQuery) {
    const demoClinicIds = new Set((await this.hiddenClinics()).demo);
    const q = query.q?.trim();
    const where: Prisma.ClinicWhereInput = {
      ...(query.plan ? { plan: query.plan } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { slug: { contains: q, mode: 'insensitive' } },
              { users: { some: { email: { contains: q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };
    const since30 = new Date(Date.now() - 30 * DAY_MS);
    const rows = await this.prisma.clinic.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        name: true,
        slug: true,
        createdAt: true,
        plan: true,
        planCycle: true,
        planExpiresAt: true,
        trialEndsAt: true,
        isTest: true,
        users: { where: { role: 'ADMIN' }, orderBy: { createdAt: 'asc' }, take: 1, select: { name: true, email: true } },
        _count: { select: { users: true, patients: true, appointments: true } },
      },
    });
    const ids = rows.map((r) => r.id);
    const [recent, lastLogins] = await Promise.all([
      this.prisma.appointment.groupBy({ by: ['clinicId'], where: { clinicId: { in: ids }, createdAt: { gte: since30 } }, _count: { _all: true } }),
      this.prisma.$queryRaw<{ clinicId: string; last: Date }[]>`
        SELECT u."clinicId" AS "clinicId", MAX(s."createdAt") AS "last"
        FROM "Session" s JOIN "User" u ON u.id = s."userId"
        WHERE u."clinicId"::text = ANY(${ids})
        GROUP BY u."clinicId"`,
    ]);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      createdAt: r.createdAt,
      plan: r.plan,
      planCycle: r.planCycle,
      planExpiresAt: r.planExpiresAt,
      planExpired: r.plan !== 'FREE' && effectivePlan(r) === 'FREE',
      isTest: r.isTest,
      onTrial: !!r.trialEndsAt && r.trialEndsAt > new Date() && r.planExpiresAt?.getTime() === r.trialEndsAt.getTime(),
      owner: r.users[0] ?? null,
      demo: demoClinicIds.has(r.id),
      users: r._count.users,
      patients: r._count.patients,
      appointments: r._count.appointments,
      appointmentsLast30: recent.find((x) => x.clinicId === r.id)?._count._all ?? 0,
      lastLoginAt: lastLogins.find((x) => x.clinicId === r.id)?.last ?? null,
    }));
  }

  /** Detalhe de uma clínica: contas e números. Nada de pacientes além da contagem. */
  async clinic(actor: Actor, id: string) {
    const clinic = await this.prisma.clinic.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        timezone: true,
        createdAt: true,
        plan: true,
        planCycle: true,
        planExpiresAt: true,
        planUpdatedAt: true,
        isTest: true,
        onlineBookingEnabled: true,
        remindersEnabled: true,
        mpAccessTokenEnc: true,
        mpAccountName: true,
        users: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            active: true,
            createdAt: true,
            emailVerifiedAt: true,
            lockedUntil: true,
            googleConnectedAt: true,
            sessions: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
          },
        },
      },
    });
    if (!clinic) throw new NotFoundException('Clínica não encontrada');
    const since30 = new Date(Date.now() - 30 * DAY_MS);
    const [patients, withoutConsent, anonymized, appointments, appointments30, records, entries, paid] = await Promise.all([
      this.prisma.patient.count({ where: { clinicId: id, anonymizedAt: null } }),
      this.prisma.patient.count({ where: { clinicId: id, anonymizedAt: null, consentAt: null } }),
      this.prisma.patient.count({ where: { clinicId: id, anonymizedAt: { not: null } } }),
      this.prisma.appointment.count({ where: { clinicId: id } }),
      this.prisma.appointment.count({ where: { clinicId: id, createdAt: { gte: since30 } } }),
      this.prisma.clinicalRecord.count({ where: { clinicId: id } }),
      this.prisma.financialEntry.count({ where: { clinicId: id } }),
      this.prisma.payment.aggregate({ where: { clinicId: id, status: 'PAID' }, _sum: { paidCents: true }, _count: true }),
    ]);
    await this.log(actor, 'VIEW_CLINIC', clinic.name);
    const { mpAccessTokenEnc, users, ...rest } = clinic;
    return {
      ...rest,
      demo: (await this.hiddenClinics()).demo.includes(id),
      mercadoPagoConnected: !!mpAccessTokenEnc,
      users: users.map(({ sessions, lockedUntil, ...u }) => ({
        ...u,
        locked: !!lockedUntil && lockedUntil > new Date(),
        lastLoginAt: sessions[0]?.createdAt ?? null,
      })),
      counts: {
        patients,
        patientsWithoutConsent: withoutConsent,
        patientsAnonymized: anonymized,
        appointments,
        appointmentsLast30: appointments30,
        records,
        financialEntries: entries,
        paymentsPaid: paid._count,
        paymentsPaidCents: paid._sum.paidCents ?? 0,
      },
    };
  }

  async updatePlan(actor: Actor, id: string, dto: UpdatePlanDto) {
    const clinic = await this.prisma.clinic.findUnique({ where: { id }, select: { name: true, plan: true, planCycle: true, planExpiresAt: true } });
    if (!clinic) throw new NotFoundException('Clínica não encontrada');
    const free = dto.plan === 'FREE';
    const data = {
      plan: dto.plan,
      planCycle: free ? null : (dto.cycle ?? null),
      planExpiresAt: free ? null : (dto.expiresAt ?? null),
      planUpdatedAt: new Date(),
    };
    await this.prisma.clinic.update({ where: { id }, data });
    const fmt = (p: Plan, c: string | null, e: Date | null) => `${p}${c ? `/${c}` : ''}${e ? ` até ${e.toISOString().slice(0, 10)}` : ''}`;
    await this.log(actor, 'CHANGE_PLAN', clinic.name, `${fmt(clinic.plan, clinic.planCycle, clinic.planExpiresAt)} -> ${fmt(data.plan, data.planCycle, data.planExpiresAt)}`);
    return { ok: true };
  }

  // ---------------------------------------------------------------- configurações

  listSettings() {
    return this.settings.list();
  }

  async updateSettings(actor: Actor, values: Record<string, unknown>) {
    const clean: Record<string, string | null> = {};
    for (const [key, value] of Object.entries(values)) {
      if (value !== null && typeof value !== 'string') throw new BadRequestException(`${key}: valor inválido`);
      clean[key] = value;
    }
    const changed = await this.settings.update(clean, actor.user.id);
    // Só os nomes das chaves: o valor de um segredo nunca vai para a trilha.
    const detail = Object.entries(clean)
      .map(([k, v]) => (v === null ? `${k} (voltou ao Railway)` : k))
      .join(', ');
    await this.log(actor, 'UPDATE_SETTINGS', undefined, detail.slice(0, 500));
    return { changed, ...this.settings.list() };
  }

  // ---------------------------------------------------------------- governança

  async governance() {
    const now = Date.now();
    const since24h = new Date(now - DAY_MS);
    const since7 = new Date(now - 7 * DAY_MS);
    const since30 = new Date(now - 30 * DAY_MS);
    // Cadastros de teste e a demonstração ficam fora dos indicadores.
    const { demo, test } = await this.hiddenClinics();
    const c = { clinicId: { notIn: [...demo, ...test] } };
    const [
      failed24h,
      failed7d,
      locked,
      reuse30,
      unverified,
      activeSessions,
      patients,
      withoutConsent,
      anonymized,
      exports30,
      exportsTotal,
      anonymizations30,
      records,
      oldestAudit,
      auditCount,
    ] = await Promise.all([
      this.prisma.auditLog.count({ where: { ...c, action: 'LOGIN_FAILED', createdAt: { gte: since24h } } }),
      this.prisma.auditLog.count({ where: { ...c, action: 'LOGIN_FAILED', createdAt: { gte: since7 } } }),
      this.prisma.user.count({ where: { ...c, lockedUntil: { gt: new Date(now) } } }),
      this.prisma.auditLog.count({ where: { ...c, action: 'REFRESH_REUSE_DETECTED', createdAt: { gte: since30 } } }),
      this.prisma.user.count({ where: { ...c, emailVerifiedAt: null, emailTokenHash: { not: null } } }),
      this.prisma.session.count({ where: { user: c, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date(now) } } }),
      this.prisma.patient.count({ where: { ...c, anonymizedAt: null } }),
      this.prisma.patient.count({ where: { ...c, anonymizedAt: null, consentAt: null } }),
      this.prisma.patient.count({ where: { ...c, anonymizedAt: { not: null } } }),
      this.prisma.auditLog.count({ where: { ...c, action: 'EXPORT', createdAt: { gte: since30 } } }),
      this.prisma.auditLog.count({ where: { ...c, action: 'EXPORT' } }),
      this.prisma.auditLog.count({ where: { ...c, action: 'ANONYMIZE', createdAt: { gte: since30 } } }),
      this.prisma.clinicalRecord.count({ where: c }),
      this.prisma.auditLog.findFirst({ orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
      this.prisma.auditLog.count(),
    ]);
    return {
      security: {
        failedLogins24h: failed24h,
        failedLogins7d: failed7d,
        lockedAccounts: locked,
        sessionTheftSuspected30d: reuse30,
        unverifiedAccounts: unverified,
        activeSessions,
      },
      lgpd: {
        patients,
        patientsWithoutConsent: withoutConsent,
        patientsAnonymized: anonymized,
        exportsLast30: exports30,
        exportsTotal,
        anonymizationsLast30: anonymizations30,
        encryptedRecords: records,
        auditRetentionDays: this.settings.get('AUDIT_RETENTION_DAYS'),
        auditEntries: auditCount,
        oldestAuditAt: oldestAudit?.createdAt ?? null,
      },
      admins: await this.admins(),
    };
  }

  async auditLog() {
    return this.prisma.platformAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }

  // ---------------------------------------------------------------- apoio

  /** Clínicas fora dos relatórios: a demonstração pública e as marcadas como teste no painel. */
  private async hiddenClinics(): Promise<{ demo: string[]; test: string[] }> {
    const emails = this.settings.get('DEMO_EMAILS');
    const [users, tests] = await Promise.all([
      emails.length ? this.prisma.user.findMany({ where: { email: { in: emails } }, select: { clinicId: true } }) : Promise.resolve([]),
      this.prisma.clinic.findMany({ where: { isTest: true }, select: { id: true } }),
    ]);
    const demo = [...new Set(users.map((u) => u.clinicId))];
    return { demo, test: tests.map((t) => t.id).filter((id) => !demo.includes(id)) };
  }

  /** Marca ou desmarca um cadastro como teste (some dos relatórios, continua funcionando). */
  async setTest(actor: Actor, id: string, isTest: boolean) {
    const clinic = await this.prisma.clinic.findUnique({ where: { id }, select: { name: true } });
    if (!clinic) throw new NotFoundException('Clínica não encontrada');
    await this.prisma.clinic.update({ where: { id }, data: { isTest } });
    await this.log(actor, isTest ? 'MARK_TEST' : 'UNMARK_TEST', clinic.name);
    return { ok: true };
  }

  // ---------------------------------------------------------------- preços

  async getPricing() {
    const pricing = await this.billing.pricing();
    return { ...pricing, options: this.billing.options(pricing) };
  }

  async updatePricing(actor: Actor, dto: UpdatePricingDto) {
    const before = await this.billing.pricing();
    const after = await this.prisma.platformPricing.update({ where: { id: 1 }, data: { ...dto, updatedById: actor.user.id } });
    const money = (c: number) => (c / 100).toFixed(2);
    const pct = (b: number) => `${(b / 100).toFixed(2)}%`;
    const fields: [string, string, string][] = [
      ['Profissional mensal', money(before.proMonthlyCents), money(after.proMonthlyCents)],
      ['Profissional anual', money(before.proAnnualCents), money(after.proAnnualCents)],
      ['Clínica mensal', money(before.clinicMonthlyCents), money(after.clinicMonthlyCents)],
      ['Clínica anual', money(before.clinicAnnualCents), money(after.clinicAnnualCents)],
      ['Repassar taxa', before.passFees ? 'sim' : 'não', after.passFees ? 'sim' : 'não'],
      ['Taxa PIX', pct(before.pixFeeBps), pct(after.pixFeeBps)],
      ['Taxa cartão', pct(before.cardFeeBps), pct(after.cardFeeBps)],
      ['Gratuito: pacientes', String(before.freeMaxPatients), String(after.freeMaxPatients)],
      ['Gratuito: cobranças/dia', String(before.freeDailyPaymentLinks), String(after.freeDailyPaymentLinks)],
      ['Gratuito: salas do Meet/dia', String(before.freeDailyMeetings), String(after.freeDailyMeetings)],
      ['Profissional: profissionais', String(before.proMaxProfessionals), String(after.proMaxProfessionals)],
      ['Profissional: recepção', String(before.proMaxReceptionists), String(after.proMaxReceptionists)],
      ['Clínica: profissionais', String(before.clinicMaxProfessionals), String(after.clinicMaxProfessionals)],
      ['Teste grátis (dias)', String(before.trialDays), String(after.trialDays)],
    ];
    const detail = fields
      .filter(([, a, b]) => a !== b)
      .map(([label, a, b]) => `${label}: ${a} -> ${b}`)
      .join('; ');
    await this.log(actor, 'CHANGE_PRICING', undefined, detail || 'sem mudanças');
    return { ...after, options: this.billing.options(after) };
  }

  // ---------------------------------------------------------------- WhatsApp embutido

  async whatsapp() {
    return { provider: this.settings.get('WHATSAPP_PROVIDER', { infer: true }), ...this.waConnection.status(), ...(await this.waOutbox.stats()) };
  }

  /**
   * Fila de mensagens do WhatsApp, da mais nova para a mais antiga, 50 por vez.
   * Sem nome nem telefone do paciente: só clínica, tipo, situação, erro e horários.
   */
  async whatsappMessages(query: WaMessagesQuery) {
    const where: Prisma.WhatsAppMessageWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.clinicId && { clinicId: query.clinicId }),
    };
    const rows = await this.prisma.whatsAppMessage.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: WA_PAGE + 1,
      ...(query.cursor && { cursor: { id: query.cursor }, skip: 1 }),
      select: {
        id: true,
        kind: true,
        status: true,
        error: true,
        createdAt: true,
        sentAt: true,
        clinic: { select: { id: true, name: true } },
        appointment: { select: { startsAt: true } },
      },
    });
    const items = rows.slice(0, WA_PAGE).map(({ appointment, ...row }) => ({ ...row, appointmentStartsAt: appointment?.startsAt ?? null }));
    // Clínicas que têm mensagens, para o filtro.
    const groups = await this.prisma.whatsAppMessage.groupBy({ by: ['clinicId'] });
    const clinics = await this.prisma.clinic.findMany({
      where: { id: { in: groups.map((g) => g.clinicId) } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
    return { items, nextCursor: rows.length > WA_PAGE ? items[items.length - 1].id : null, clinics };
  }

  /**
   * Limpeza manual da fila: só mensagens já resolvidas (enviadas, com falha ou ignoradas) com mais de 7 dias.
   * As mais novas continuam: ligam as respostas 1, 2 e 3 dos pacientes à mensagem e impedem mandar o mesmo aviso duas vezes.
   * (A limpeza automática apaga tudo com mais de 90 dias.)
   */
  async cleanupWhatsappMessages(actor: Actor) {
    const { count } = await this.prisma.whatsAppMessage.deleteMany({
      where: { status: { not: 'PENDING' }, createdAt: { lt: new Date(Date.now() - WA_KEEP_DAYS * DAY_MS) } },
    });
    await this.log(actor, 'WHATSAPP_QUEUE_CLEANUP', undefined, `${count} mensagens`);
    return { deleted: count };
  }

  /** Liga o envio pelo WhatsApp próprio e começa a conexão (o QR Code aparece em seguida no status). */
  async connectWhatsapp(actor: Actor) {
    if (this.settings.get('WHATSAPP_PROVIDER', { infer: true }) !== 'baileys') {
      await this.settings.update({ WHATSAPP_PROVIDER: 'baileys' }, actor.user.id);
    }
    await this.waConnection.start();
    await this.log(actor, 'WHATSAPP_CONNECT');
    return this.whatsapp();
  }

  async disconnectWhatsapp(actor: Actor) {
    await this.waConnection.logout();
    await this.log(actor, 'WHATSAPP_DISCONNECT');
    return this.whatsapp();
  }

  /** Textos das mensagens automáticas (o editado ou o padrão). */
  whatsappTemplates() {
    return this.waTemplates.list();
  }

  async updateWhatsappTemplate(actor: Actor, key: string, variants: string[]) {
    const view = await this.waTemplates.update(key, variants, actor.user.id);
    await this.log(actor, 'WHATSAPP_TEMPLATE_UPDATE', key);
    return view;
  }

  async resetWhatsappTemplate(actor: Actor, key: string) {
    const view = await this.waTemplates.reset(key);
    await this.log(actor, 'WHATSAPP_TEMPLATE_RESET', key);
    return view;
  }

  private async log(actor: Actor, action: string, target?: string, detail?: string): Promise<void> {
    await this.prisma.platformAuditLog.create({
      data: { userId: actor.user.id, email: actor.email, action, target: target?.slice(0, 120), detail: detail?.slice(0, 500), ip: actor.ip?.slice(0, 64) },
    });
  }
}
