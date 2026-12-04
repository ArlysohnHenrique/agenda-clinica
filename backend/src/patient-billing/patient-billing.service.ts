import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { BillingMode, Clinic, PaymentKind, PaymentMethod, PaymentStatus, Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { LimitsService } from '../billing/limits.service';
import { AuthUser } from '../common/auth-user';
import { randomToken } from '../common/crypto';
import { NOT_BOOKED_STATUSES } from '../common/scheduling';
import { addMonthsYmd, zonedParts, zonedToUtc } from '../common/timezone';
import { Env } from '../config/env';
import { chargeAmounts, chargeTitle, PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { SendNowResult, WaOutboxService } from '../whatsapp/wa-outbox.service';
import { CreatePackageDto, UpdatePatientBillingDto } from './patient-billing.dto';
import { syncPatientPackages, unpaidAppointment } from './packages';

/** A mensalidade sai a partir das 9h (fuso da clínica). */
const CHARGE_HOUR = 9;
/** Se a rotina não rodou no dia (servidor fora do ar), ainda cobra até 3 dias depois. */
const CATCH_UP_DAYS = 3;

export interface ChargeView {
  id: string;
  kind: PaymentKind;
  title: string | null;
  status: PaymentStatus | 'EXPIRED';
  baseCents: number;
  pixCents: number;
  cardCents: number;
  url: string;
  sessions: number;
  createdAt: Date;
  paidAt: Date | null;
  patient: { id: string; name: string } | null;
  /** Só quando pediram o envio: se saiu pelo WhatsApp do sistema (senão, o motivo). */
  whatsapp?: SendNowResult;
}

export interface PackageView {
  id: string;
  sessions: number;
  priceCents: number;
  autoRenew: boolean;
  paidAt: Date | null;
  canceledAt: Date | null;
  renewedAt: Date | null;
  createdAt: Date;
  professional: { id: string; name: string };
  /** Sessões ligadas ao pacote (marcadas, realizadas ou faltas). */
  scheduled: number;
  /** Dessas, as que já aconteceram (horário passou). */
  used: number;
  /** Cobrança em aberto ou paga do pacote. */
  charge: ChargeView | null;
}

export interface BillingOverview {
  sessionPriceCents: number | null;
  billingMode: BillingMode;
  billingDay: number | null;
  /** A clínica recebe pelo Mercado Pago (sem isso não há link de cobrança). */
  paymentsEnabled: boolean;
  /** Mensalidade: próxima data de cobrança (AAAA-MM-DD) e o que entraria nela hoje. */
  nextMonthly: { date: string; sessions: number; totalCents: number } | null;
  packages: PackageView[];
  charges: ChargeView[];
}

const chargeInclude = {
  package: { select: { sessions: true } },
  patient: { select: { id: true, name: true } },
  _count: { select: { items: true } },
} satisfies Prisma.PaymentInclude;
type ChargeRow = Prisma.PaymentGetPayload<{ include: typeof chargeInclude }>;

/**
 * Cobrança do paciente: valor da sessão, mensalidade (soma das sessões do mês, cobrada no dia escolhido)
 * e pacotes de sessões pagos antes (renovados sozinhos na última sessão).
 */
@Injectable()
export class PatientBillingService {
  private readonly logger = new Logger('CobrancaPaciente');
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
    private readonly whatsapp: WaOutboxService,
    private readonly limits: LimitsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ---------- ficha do paciente ----------

  async overview(actor: AuthUser, patientId: string): Promise<BillingOverview> {
    const patient = await this.findPatient(actor, patientId);
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId } });
    await syncPatientPackages(this.prisma, patientId);
    const now = new Date();
    const own = actor.role === Role.PROFESSIONAL ? { professionalId: actor.id } : {};

    const packages = await this.prisma.sessionPackage.findMany({
      where: { patientId, ...own },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: {
        professional: { select: { id: true, name: true } },
        appointments: { where: { status: { notIn: NOT_BOOKED_STATUSES } }, select: { startsAt: true } },
        payments: { where: { status: { not: 'CANCELED' } }, orderBy: { createdAt: 'desc' }, take: 1, include: chargeInclude },
      },
    });
    const charges = await this.prisma.payment.findMany({
      where: { patientId, kind: { in: ['MONTHLY', 'PACKAGE'] }, ...own },
      orderBy: { createdAt: 'desc' },
      take: 12,
      include: chargeInclude,
    });

    let nextMonthly: BillingOverview['nextMonthly'] = null;
    if (patient.billingMode === 'MONTHLY' && patient.billingDay) {
      const local = zonedParts(now, clinic.timezone).ymd;
      const thisMonth = `${local.slice(0, 8)}${String(patient.billingDay).padStart(2, '0')}`;
      const charged = await this.prisma.payment.count({ where: { patientId, kind: 'MONTHLY', period: local.slice(0, 7), status: { not: 'CANCELED' } } });
      const date = thisMonth >= local.slice(0, 10) && !charged ? thisMonth : addMonthsYmd(thisMonth, 1);
      const items = await this.monthlyItems(clinic, patientId, zonedToUtc(date, CHARGE_HOUR * 60, clinic.timezone));
      nextMonthly = { date, sessions: items.length, totalCents: items.reduce((sum, i) => sum + i.amountCents, 0) };
    }

    return {
      sessionPriceCents: patient.sessionPriceCents,
      billingMode: patient.billingMode,
      billingDay: patient.billingDay,
      paymentsEnabled: !!clinic.mpAccessTokenEnc,
      nextMonthly,
      packages: packages.map((p) => ({
        id: p.id,
        sessions: p.sessions,
        priceCents: p.priceCents,
        autoRenew: p.autoRenew,
        paidAt: p.paidAt,
        canceledAt: p.canceledAt,
        renewedAt: p.renewedAt,
        createdAt: p.createdAt,
        professional: p.professional,
        scheduled: p.appointments.length,
        used: p.appointments.filter((a) => a.startsAt <= now).length,
        charge: p.payments[0] ? this.view(p.payments[0]) : null,
      })),
      charges: charges.map((c) => this.view(c)),
    };
  }

  async updateSettings(actor: AuthUser, patientId: string, dto: UpdatePatientBillingDto): Promise<BillingOverview> {
    const patient = await this.findPatient(actor, patientId);
    const mode = dto.billingMode ?? patient.billingMode;
    const day = dto.billingDay !== undefined ? dto.billingDay : patient.billingDay;
    if (mode === 'MONTHLY' && !day) throw new BadRequestException('Escolha o dia do mês em que a mensalidade é cobrada.');
    await this.prisma.patient.update({
      where: { id: patientId },
      data: { sessionPriceCents: dto.sessionPriceCents, billingMode: dto.billingMode, billingDay: dto.billingDay },
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE_BILLING', entity: 'Patient', entityId: patientId });
    return this.overview(actor, patientId);
  }

  // ---------- pacotes ----------

  async createPackage(actor: AuthUser, patientId: string, dto: CreatePackageDto): Promise<{ package: { id: string }; charge: ChargeView | null }> {
    await this.findPatient(actor, patientId);
    if (actor.role === Role.PROFESSIONAL && dto.professionalId !== actor.id) throw new ForbiddenException('Você só pode criar pacotes da sua agenda');
    const professional = await this.prisma.user.findFirst({
      where: { id: dto.professionalId, clinicId: actor.clinicId, active: true, role: { in: [Role.PROFESSIONAL, Role.ADMIN] } },
      select: { id: true },
    });
    if (!professional) throw new BadRequestException('Profissional inválido');

    const pkg = await this.prisma.$transaction(async (tx) => {
      // Criar um pacote liga o paciente à cobrança por pacote.
      await tx.patient.update({ where: { id: patientId }, data: { billingMode: 'PACKAGE' } });
      const created = await tx.sessionPackage.create({
        data: {
          clinicId: actor.clinicId,
          patientId,
          professionalId: dto.professionalId,
          sessions: dto.sessions,
          priceCents: dto.priceCents,
          autoRenew: dto.autoRenew ?? true,
        },
      });
      await syncPatientPackages(tx, patientId);
      return created;
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE_PACKAGE', entity: 'Patient', entityId: patientId });

    const charge = dto.sendCharge ? await this.chargePackage(actor, pkg.id) : null;
    return { package: { id: pkg.id }, charge };
  }

  /** Gera (ou reaproveita) o link do pacote e manda ao paciente pelo WhatsApp do sistema. */
  async chargePackage(actor: AuthUser, packageId: string): Promise<ChargeView> {
    const pkg = await this.findPackage(actor, packageId);
    if (pkg.canceledAt) throw new BadRequestException('Pacote cancelado.');
    if (pkg.paidAt) throw new BadRequestException('Este pacote já está pago.');
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId } });
    this.assertPayments(clinic);
    const payment = (await this.packageCharge(clinic, pkg, 'throw'))!;
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE_PACKAGE_CHARGE', entity: 'Payment', entityId: payment.id });
    return this.sendCharge(actor, payment);
  }

  /** Pacote pago de outro jeito (dinheiro, transferência...), com ou sem link enviado. */
  async registerPackage(actor: AuthUser, packageId: string, method: PaymentMethod): Promise<ChargeView> {
    const pkg = await this.findPackage(actor, packageId);
    if (pkg.canceledAt) throw new BadRequestException('Pacote cancelado.');
    if (pkg.paidAt) throw new BadRequestException('Este pacote já está pago.');
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId } });
    const open = await this.prisma.payment.findFirst({ where: { packageId, status: 'PENDING' }, orderBy: { createdAt: 'desc' } });
    // Sem link enviado: a cobrança é criada só para registrar (não conta no limite de links do plano).
    const payment =
      open ??
      (await this.prisma.payment.create({
        data: {
          clinicId: clinic.id,
          kind: 'PACKAGE',
          packageId,
          patientId: pkg.patientId,
          professionalId: pkg.professionalId,
          baseCents: pkg.priceCents,
          ...chargeAmounts(clinic, pkg.priceCents),
          token: randomToken(32),
        },
      }));
    return this.registerCharge(actor, payment.id, method);
  }

  /** Cancela o pacote: as sessões que ainda não aconteceram deixam de ser cobertas por ele. */
  async cancelPackage(actor: AuthUser, packageId: string): Promise<void> {
    const pkg = await this.findPackage(actor, packageId);
    if (pkg.canceledAt) return;
    await this.prisma.$transaction([
      this.prisma.sessionPackage.update({ where: { id: packageId }, data: { canceledAt: new Date() } }),
      this.prisma.appointment.updateMany({ where: { packageId, startsAt: { gt: new Date() } }, data: { packageId: null } }),
      this.prisma.payment.updateMany({ where: { packageId, status: 'PENDING' }, data: { status: 'CANCELED' } }),
    ]);
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CANCEL_PACKAGE', entity: 'Patient', entityId: pkg.patientId });
  }

  // ---------- mensalidade ----------

  /** "Cobrar mensalidade agora": junta as sessões do mês ainda não cobradas e manda o link. */
  async chargeMonthNow(actor: AuthUser, patientId: string): Promise<ChargeView> {
    await this.findPatient(actor, patientId);
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId } });
    this.assertPayments(clinic);
    const payment = await this.monthlyCharge(clinic, patientId, new Date(), 'throw');
    if (!payment) throw new BadRequestException('Nenhuma sessão com valor para cobrar neste mês.');
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE_MONTHLY_CHARGE', entity: 'Payment', entityId: payment.id });
    return this.sendCharge(actor, payment);
  }

  // ---------- cobranças (financeiro) ----------

  /** Mensalidades e pacotes dos últimos dias (aba do financeiro). */
  async listCharges(actor: AuthUser, days = 60): Promise<ChargeView[]> {
    const rows = await this.prisma.payment.findMany({
      where: { clinicId: actor.clinicId, kind: { in: ['MONTHLY', 'PACKAGE'] }, createdAt: { gte: new Date(Date.now() - days * 86_400_000) } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: chargeInclude,
    });
    return rows.map((r) => this.view(r));
  }

  /** Pagou de outro jeito (dinheiro, transferência...): a equipe registra e a baixa é igual à do link. */
  async registerCharge(actor: AuthUser, paymentId: string, method: PaymentMethod): Promise<ChargeView> {
    const payment = await this.prisma.payment.findFirst({ where: { id: paymentId, clinicId: actor.clinicId, kind: { in: ['MONTHLY', 'PACKAGE'] } } });
    if (!payment) throw new NotFoundException('Cobrança não encontrada');
    if (payment.status === 'PAID') throw new BadRequestException('Esta cobrança já está paga.');
    if (payment.status === 'CANCELED') throw new BadRequestException('Esta cobrança foi cancelada.');
    if (payment.kind === 'MONTHLY') await this.payments.refreshMonthly(payment.id);
    const fresh = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (fresh.status !== 'PENDING') throw new BadRequestException('As sessões desta mensalidade foram canceladas.');
    await this.payments.settle(paymentId, { paidCents: fresh.baseCents, feeCents: 0, method, via: 'registrado pela equipe', actorId: actor.id });
    return this.view(await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: chargeInclude }));
  }

  // ---------- rotina (a cada hora) ----------

  @Cron('20 * * * *')
  async runScheduled(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.runMonthlyCharges(now);
      await this.renewPackages(now);
    } catch (error) {
      this.logger.warn(`Falha na rotina de cobranças: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** No dia da mensalidade de cada paciente (a partir das 9h), cobra as sessões do mês. */
  async runMonthlyCharges(now = new Date()): Promise<number> {
    let created = 0;
    const clinics = await this.prisma.clinic.findMany({ where: { mpAccessTokenEnc: { not: null } } });
    for (const clinic of clinics) {
      const local = zonedParts(now, clinic.timezone);
      if (local.minuteOfDay < CHARGE_HOUR * 60) continue;
      const day = Number(local.ymd.slice(8, 10));
      const patients = await this.prisma.patient.findMany({
        where: {
          clinicId: clinic.id,
          billingMode: 'MONTHLY',
          billingDay: { lte: day, gte: day - CATCH_UP_DAYS },
          archivedAt: null,
          anonymizedAt: null,
          // Uma mensalidade por mês (se a equipe já cobrou com o botão, a rotina não cobra de novo).
          payments: { none: { kind: 'MONTHLY', period: local.ymd.slice(0, 7), status: { not: 'CANCELED' } } },
        },
        select: { id: true },
      });
      for (const patient of patients) {
        try {
          const payment = await this.monthlyCharge(clinic, patient.id, now, 'skip');
          if (!payment) continue;
          created++;
          await this.audit.log({ clinicId: clinic.id, userId: null, action: 'CREATE_MONTHLY_CHARGE', entity: 'Payment', entityId: payment.id });
          await this.whatsapp.sendCharge(payment.id);
        } catch (error) {
          this.logger.warn(`Falha ao cobrar mensalidade: ${(error as Error).message}`);
        }
      }
    }
    return created;
  }

  /** Pacote que chegou à última sessão (o horário dela passou): cria um pacote igual e manda a cobrança. */
  async renewPackages(now = new Date()): Promise<number> {
    let renewed = 0;
    const candidates = await this.prisma.sessionPackage.findMany({
      where: { autoRenew: true, canceledAt: null, renewedAt: null, patient: { billingMode: 'PACKAGE', archivedAt: null, anonymizedAt: null } },
      include: {
        clinic: true,
        _count: { select: { appointments: { where: { status: { notIn: NOT_BOOKED_STATUSES }, startsAt: { lte: now } } } } },
      },
    });
    for (const pkg of candidates.filter((p) => p._count.appointments >= p.sessions)) {
      try {
        const next = await this.prisma.$transaction(async (tx) => {
          const { count } = await tx.sessionPackage.updateMany({ where: { id: pkg.id, renewedAt: null }, data: { renewedAt: now } });
          if (!count) return null;
          const created = await tx.sessionPackage.create({
            data: {
              clinicId: pkg.clinicId,
              patientId: pkg.patientId,
              professionalId: pkg.professionalId,
              sessions: pkg.sessions,
              priceCents: pkg.priceCents,
              autoRenew: true,
            },
          });
          await syncPatientPackages(tx, pkg.patientId);
          return created;
        });
        if (!next) continue;
        renewed++;
        await this.audit.log({ clinicId: pkg.clinicId, userId: null, action: 'RENEW_PACKAGE', entity: 'Patient', entityId: pkg.patientId });
        if (!pkg.clinic.mpAccessTokenEnc) continue;
        const payment = await this.packageCharge(pkg.clinic, next, 'skip');
        if (payment) await this.whatsapp.sendCharge(payment.id);
      } catch (error) {
        this.logger.warn(`Falha ao renovar pacote: ${(error as Error).message}`);
      }
    }
    return renewed;
  }

  // ---------- regras ----------

  /**
   * Sessões que entram na mensalidade do mês de `at`: as do mês (marcadas, realizadas ou faltas) e as do mês
   * anterior que ficaram sem cobrança, com valor, fora de pacote e ainda não pagas nem cobradas.
   */
  private async monthlyItems(clinic: Clinic, patientId: string, at: Date): Promise<{ appointmentId: string; professionalId: string; amountCents: number }[]> {
    const first = `${zonedParts(at, clinic.timezone).ymd.slice(0, 7)}-01`;
    const monthStart = zonedToUtc(first, 0, clinic.timezone);
    const monthEnd = zonedToUtc(addMonthsYmd(first, 1), 0, clinic.timezone);
    const prevStart = zonedToUtc(addMonthsYmd(first, -1), 0, clinic.timezone);
    const rows = await this.prisma.appointment.findMany({
      where: {
        clinicId: clinic.id,
        patientId,
        packageId: null,
        priceCents: { gt: 0 },
        OR: [{ startsAt: { gte: monthStart, lt: monthEnd } }, { startsAt: { gte: prevStart, lt: monthStart } }],
        ...unpaidAppointment,
      },
      orderBy: { startsAt: 'asc' },
      select: { id: true, professionalId: true, priceCents: true },
    });
    return rows.map((r) => ({ appointmentId: r.id, professionalId: r.professionalId, amountCents: r.priceCents ?? 0 }));
  }

  /** Cria a mensalidade do mês (ou junta sessões novas à que está em aberto). null quando não há o que cobrar. */
  private async monthlyCharge(clinic: Clinic, patientId: string, now: Date, onLimit: 'throw' | 'skip') {
    const items = await this.monthlyItems(clinic, patientId, now);
    if (!items.length) return null;
    const period = zonedParts(now, clinic.timezone).ymd.slice(0, 7);
    const open = await this.prisma.payment.findFirst({ where: { patientId, kind: 'MONTHLY', period, status: 'PENDING' }, include: { items: true } });
    if (!open) {
      if (!(await this.withinLimit(clinic.id, onLimit))) return null;
    }
    const all = [...(open?.items ?? []).map((i) => ({ appointmentId: i.appointmentId, amountCents: i.amountCents })), ...items];
    const baseCents = all.reduce((sum, i) => sum + i.amountCents, 0);
    const ids = items.map((i) => i.appointmentId);
    return this.prisma.$transaction(async (tx) => {
      const payment = open
        ? await tx.payment.update({ where: { id: open.id }, data: { baseCents, ...chargeAmounts(clinic, baseCents) } })
        : await tx.payment.create({
            data: {
              clinicId: clinic.id,
              kind: 'MONTHLY',
              period,
              patientId,
              professionalId: mostFrequent(items.map((i) => i.professionalId)),
              baseCents,
              ...chargeAmounts(clinic, baseCents),
              token: randomToken(32),
            },
          });
      await tx.paymentItem.createMany({ data: items.map((i) => ({ paymentId: payment.id, appointmentId: i.appointmentId, amountCents: i.amountCents })) });
      // Links avulsos dessas sessões que estavam em aberto: a mensalidade substitui.
      await tx.payment.updateMany({ where: { appointmentId: { in: ids }, kind: 'SESSION', status: 'PENDING' }, data: { status: 'CANCELED' } });
      return payment;
    });
  }

  /** Cobrança do pacote: reaproveita a que está em aberto (valor atualizado) ou cria uma nova. */
  private async packageCharge(clinic: Clinic, pkg: { id: string; patientId: string; professionalId: string; priceCents: number }, onLimit: 'throw' | 'skip') {
    const amounts = { baseCents: pkg.priceCents, ...chargeAmounts(clinic, pkg.priceCents) };
    const open = await this.prisma.payment.findFirst({ where: { packageId: pkg.id, status: 'PENDING' }, orderBy: { createdAt: 'desc' } });
    if (open) return this.prisma.payment.update({ where: { id: open.id }, data: amounts });
    if (!(await this.withinLimit(clinic.id, onLimit))) return null;
    return this.prisma.payment.create({
      data: {
        ...amounts,
        clinicId: clinic.id,
        kind: 'PACKAGE',
        packageId: pkg.id,
        patientId: pkg.patientId,
        professionalId: pkg.professionalId,
        token: randomToken(32),
      },
    });
  }

  private async withinLimit(clinicId: string, onLimit: 'throw' | 'skip'): Promise<boolean> {
    if (onLimit === 'throw') {
      await this.limits.assertCanCreatePaymentLink(clinicId);
      return true;
    }
    return (await this.limits.paymentLinksLeftToday(clinicId)) !== 0;
  }

  private async sendCharge(actor: AuthUser, payment: { id: string }): Promise<ChargeView> {
    const whatsapp = await this.whatsapp.sendCharge(payment.id);
    if (whatsapp.sent)
      await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'WHATSAPP_CHARGE_SENT', entity: 'Payment', entityId: payment.id });
    const row = await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id }, include: chargeInclude });
    return { ...this.view(row), whatsapp };
  }

  private assertPayments(clinic: Clinic): void {
    if (!clinic.mpAccessTokenEnc) throw new BadRequestException('Configure o Mercado Pago em Clínica → Pagamentos para cobrar por link.');
  }

  private async findPatient(actor: AuthUser, patientId: string) {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, clinicId: actor.clinicId, anonymizedAt: null },
      select: { id: true, billingMode: true, billingDay: true, sessionPriceCents: true },
    });
    if (!patient) throw new NotFoundException('Paciente não encontrado');
    return patient;
  }

  private async findPackage(actor: AuthUser, packageId: string) {
    const pkg = await this.prisma.sessionPackage.findFirst({ where: { id: packageId, clinicId: actor.clinicId } });
    if (!pkg) throw new NotFoundException('Pacote não encontrado');
    if (actor.role === Role.PROFESSIONAL && pkg.professionalId !== actor.id) throw new ForbiddenException('Você só pode mexer nos pacotes da sua agenda');
    return pkg;
  }

  private view(row: ChargeRow): ChargeView {
    const expired = row.status === 'PENDING' && row.expiresAt < new Date();
    return {
      id: row.id,
      kind: row.kind,
      title: chargeTitle(row),
      status: expired ? 'EXPIRED' : row.status,
      baseCents: row.baseCents,
      pixCents: row.pixCents,
      cardCents: row.cardCents,
      url: `${this.config.get('FRONTEND_URL', { infer: true })}/pagar/${row.token}`,
      sessions: row.kind === 'PACKAGE' ? (row.package?.sessions ?? 0) : row._count.items,
      createdAt: row.createdAt,
      paidAt: row.paidAt,
      patient: row.patient,
    };
  }
}

function mostFrequent(ids: string[]): string {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}
