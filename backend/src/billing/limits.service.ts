import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { zonedParts, zonedToUtc } from '../common/timezone';
import { DemoService } from '../demo/demo.service';
import { PrismaService } from '../prisma/prisma.service';
import { effectivePlan, limitsFor, PlanLimits, UNLIMITED } from './plans';

type Db = PrismaService | Prisma.TransactionClient;
const PLAN_NAME = { FREE: 'Gratuito', PROFESSIONAL: 'Profissional', CLINIC: 'Clínica' } as const;
const UPGRADE = 'Para mais, assine um plano em Assinatura.';

export type LimitKind = 'patients' | 'professionals' | 'receptionists' | 'paymentLinks' | 'meetings' | 'reminders';

/** Erro de limite do plano: o código permite à tela mostrar o convite para assinar. */
function limitError(message: string, limit: LimitKind, plan: PlanLimits['plan']): ForbiddenException {
  return new ForbiddenException({ statusCode: 403, error: 'Forbidden', message, code: 'PLAN_LIMIT', limit, plan });
}

/**
 * Limites dos planos. Só travam o que é NOVO (cadastrar paciente, pessoa da equipe, cobrança):
 * nada já existente é bloqueado, apagado ou escondido, em nenhum plano nem com o plano vencido.
 */
@Injectable()
export class LimitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly demo: DemoService,
  ) {}

  async limits(clinicId: string, db: Db = this.prisma): Promise<PlanLimits> {
    const [clinic, pricing] = await Promise.all([
      db.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { plan: true, planExpiresAt: true } }),
      db.platformPricing.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} }),
    ]);
    const plan = effectivePlan(clinic);
    // A demonstração pública mostra tudo, sem limites.
    if (await this.demo.isDemoClinic(clinicId)) return { plan, ...UNLIMITED };
    return limitsFor(plan, pricing);
  }

  activePatients(clinicId: string, db: Db = this.prisma): Promise<number> {
    return db.patient.count({ where: { clinicId, archivedAt: null, anonymizedAt: null } });
  }

  /** Antes de cadastrar (ou desarquivar) um paciente. public: mensagem para a página de agendamento. */
  async assertCanAddPatient(clinicId: string, options: { db?: Db; public?: boolean } = {}): Promise<void> {
    const db = options.db ?? this.prisma;
    const limits = await this.limits(clinicId, db);
    if (limits.maxPatients === null) return;
    if ((await this.activePatients(clinicId, db)) < limits.maxPatients) return;
    if (options.public) {
      throw new ForbiddenException('Esta agenda não está recebendo novos pacientes pelo site no momento. Entre em contato com o profissional.');
    }
    throw limitError(
      `O plano ${PLAN_NAME[limits.plan]} permite até ${limits.maxPatients} pacientes ativos. Arquive quem encerrou o atendimento ou assine um plano em Assinatura.`,
      'patients',
      limits.plan,
    );
  }

  /** Antes de ativar uma pessoa da equipe num papel (cadastro, reativação ou troca de papel). */
  async assertCanAddUser(clinicId: string, role: Role, excludeUserId?: string): Promise<void> {
    const limits = await this.limits(clinicId);
    const reception = role === Role.RECEPTIONIST;
    const max = reception ? limits.maxReceptionists : limits.maxProfessionals;
    if (max === null) return;
    const count = await this.prisma.user.count({
      where: {
        clinicId,
        active: true,
        role: reception ? Role.RECEPTIONIST : { in: [Role.ADMIN, Role.PROFESSIONAL] },
        ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      },
    });
    if (count < max) return;
    const what = reception
      ? max === 0
        ? 'não inclui recepção'
        : `permite até ${max} ${max === 1 ? 'pessoa' : 'pessoas'} na recepção`
      : `permite até ${max} ${max === 1 ? 'profissional' : 'profissionais'} (administradores contam)`;
    throw limitError(`O plano ${PLAN_NAME[limits.plan]} ${what}. ${UPGRADE}`, reception ? 'receptionists' : 'professionals', limits.plan);
  }

  /** Cobranças por link ainda disponíveis hoje (null = sem limite). */
  async paymentLinksLeftToday(clinicId: string): Promise<number | null> {
    const limits = await this.limits(clinicId);
    if (limits.dailyPaymentLinks === null) return null;
    const today = await this.prisma.payment.count({ where: { clinicId, createdAt: { gte: await this.startOfDay(clinicId) } } });
    return Math.max(0, limits.dailyPaymentLinks - today);
  }

  async assertCanCreatePaymentLink(clinicId: string): Promise<void> {
    const left = await this.paymentLinksLeftToday(clinicId);
    if (left === null || left > 0) return;
    const limits = await this.limits(clinicId);
    throw limitError(`O plano ${PLAN_NAME[limits.plan]} permite ${limits.dailyPaymentLinks} cobranças por link por dia. ${UPGRADE}`, 'paymentLinks', limits.plan);
  }

  async assertReminders(clinicId: string): Promise<void> {
    const limits = await this.limits(clinicId);
    if (!limits.reminders) throw limitError(`Os lembretes por WhatsApp não fazem parte do plano ${PLAN_NAME[limits.plan]}. ${UPGRADE}`, 'reminders', limits.plan);
  }

  /** Salas do Meet ainda disponíveis hoje (null = sem limite). Conta as salas criadas pelo registro de auditoria. */
  async meetingsLeftToday(clinicId: string): Promise<number | null> {
    const limits = await this.limits(clinicId);
    if (limits.dailyMeetings === null) return null;
    const today = await this.prisma.auditLog.count({ where: { clinicId, action: 'MEETING_CREATED', createdAt: { gte: await this.startOfDay(clinicId) } } });
    return Math.max(0, limits.dailyMeetings - today);
  }

  async assertCanCreateMeeting(clinicId: string): Promise<void> {
    const left = await this.meetingsLeftToday(clinicId);
    if (left === null || left > 0) return;
    const limits = await this.limits(clinicId);
    throw limitError(`O plano ${PLAN_NAME[limits.plan]} permite ${limits.dailyMeetings} salas do Meet por dia. ${UPGRADE}`, 'meetings', limits.plan);
  }

  /** Início do dia de hoje no fuso da clínica. */
  private async startOfDay(clinicId: string): Promise<Date> {
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { timezone: true } });
    return zonedToUtc(zonedParts(new Date(), clinic.timezone).ymd, 0, clinic.timezone);
  }

  /** Uso atual, para a tela Assinatura. */
  async usage(clinicId: string) {
    const [limits, patients, professionals, receptionists, linksLeft, meetingsLeft] = await Promise.all([
      this.limits(clinicId),
      this.activePatients(clinicId),
      this.prisma.user.count({ where: { clinicId, active: true, role: { in: [Role.ADMIN, Role.PROFESSIONAL] } } }),
      this.prisma.user.count({ where: { clinicId, active: true, role: Role.RECEPTIONIST } }),
      this.paymentLinksLeftToday(clinicId),
      this.meetingsLeftToday(clinicId),
    ]);
    return { limits, patients, professionals, receptionists, paymentLinksLeftToday: linksLeft, meetingsLeftToday: meetingsLeft };
  }
}
