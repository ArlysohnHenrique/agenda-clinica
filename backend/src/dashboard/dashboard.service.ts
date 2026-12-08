import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { addDaysYmd, addMonthsYmd, zonedParts, zonedToUtc } from '../common/timezone';
import { FORM_DEFS } from '../forms/form-defs';
import { PrismaService } from '../prisma/prisma.service';

/** Quanto tempo para trás o cartão "Acontecendo agora" olha. */
const ACTIVITY_DAYS = 3;
const ACTIVITY_LIMIT = 8;

export type ActivityItem =
  | { kind: 'FORM_ANSWERED'; at: string; patientId: string; patientName: string; title: string }
  | { kind: 'PAYMENT_PAID'; at: string; patientId: string | null; patientName: string | null; cents: number; method: string | null }
  | { kind: 'BIRTHDAY'; at: string; patientId: string; patientName: string; when: 'TODAY' | 'TOMORROW' };

export interface DashboardFinance {
  /** Recebido em cada um dos últimos 6 meses (o último é o mês atual). */
  months: { month: string; incomeCents: number }[];
  receivedCents: number;
  /** Atendimentos do mês com valor, não cancelados e ainda sem recebimento (sessões de pacote ficam de fora). */
  toReceiveCents: number;
}

/** Dinheiro do período escolhido no Painel (hoje, um mês ou desde sempre). */
export interface DashboardMoney {
  /** Recebimentos lançados no financeiro com data no período (inclui mensalidades e pacotes). */
  receivedCents: number;
  /** Atendimentos do período com valor, não cancelados e ainda sem recebimento (sessões de pacote ficam de fora). */
  toReceiveCents: number;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Acontecendo agora: questionários respondidos (só os que a pessoa enviou, como no prontuário),
   * pagamentos aprovados (o profissional vê só os dele; a recepção e o administrador, todos) e aniversários de hoje e amanhã.
   */
  async activity(actor: AuthUser): Promise<ActivityItem[]> {
    const since = new Date(Date.now() - ACTIVITY_DAYS * 86_400_000);
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { timezone: true } });
    const today = zonedParts(new Date(), clinic.timezone).ymd;
    const tomorrow = addDaysYmd(today, 1);

    const [forms, payments, birthdays] = await Promise.all([
      actor.role === Role.RECEPTIONIST
        ? Promise.resolve([])
        : this.prisma.formRequest.findMany({
            where: { clinicId: actor.clinicId, professionalId: actor.id, status: 'ANSWERED', answeredAt: { gte: since } },
            select: { kind: true, answeredAt: true, patient: { select: { id: true, name: true } } },
            orderBy: { answeredAt: 'desc' },
            take: ACTIVITY_LIMIT,
          }),
      this.prisma.payment.findMany({
        where: {
          clinicId: actor.clinicId,
          status: 'PAID',
          paidAt: { gte: since },
          ...(actor.role === Role.PROFESSIONAL && { professionalId: actor.id }),
        },
        select: { paidAt: true, paidCents: true, baseCents: true, method: true, patient: { select: { id: true, name: true } } },
        orderBy: { paidAt: 'desc' },
        take: ACTIVITY_LIMIT,
      }),
      this.birthdays(actor.clinicId, today, tomorrow),
    ]);

    const items: ActivityItem[] = [
      ...forms.map((f) => ({
        kind: 'FORM_ANSWERED' as const,
        at: f.answeredAt!.toISOString(),
        patientId: f.patient.id,
        patientName: f.patient.name,
        title: FORM_DEFS[f.kind].title,
      })),
      ...payments.map((p) => ({
        kind: 'PAYMENT_PAID' as const,
        at: p.paidAt!.toISOString(),
        patientId: p.patient?.id ?? null,
        patientName: p.patient?.name ?? null,
        cents: p.paidCents ?? p.baseCents,
        method: p.method,
      })),
    ].sort((a, b) => b.at.localeCompare(a.at));

    // Aniversários vêm primeiro (são do dia), depois o mais recente.
    return [...birthdays, ...items].slice(0, ACTIVITY_LIMIT);
  }

  private async birthdays(clinicId: string, today: string, tomorrow: string): Promise<ActivityItem[]> {
    const md = (ymd: string) => ymd.slice(5);
    const rows = await this.prisma.$queryRaw<{ id: string; name: string; md: string }[]>`
      SELECT id, name, to_char("birthDate", 'MM-DD') AS md
      FROM "Patient"
      WHERE "clinicId" = ${clinicId}::uuid AND "archivedAt" IS NULL AND "birthDate" IS NOT NULL
        AND to_char("birthDate", 'MM-DD') IN (${md(today)}, ${md(tomorrow)})
      ORDER BY name
      LIMIT ${ACTIVITY_LIMIT}`;
    return rows.map((r) => ({
      kind: 'BIRTHDAY' as const,
      at: today,
      patientId: r.id,
      patientName: r.name,
      when: r.md === md(today) ? ('TODAY' as const) : ('TOMORROW' as const),
    }));
  }

  /** Gráfico do Painel (administrador e recepção): recebido nos últimos 6 meses e o que falta receber no mês. */
  /** Recebido e a receber entre from e to (instantes); sem eles, desde sempre. */
  async money(actor: AuthUser, from?: string, to?: string): Promise<DashboardMoney> {
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { timezone: true } });
    // O lançamento guarda só o dia: o período vira dias no fuso da clínica.
    const fromYmd = from ? zonedParts(new Date(from), clinic.timezone).ymd : null;
    const toYmd = to ? zonedParts(new Date(to), clinic.timezone).ymd : null;
    const [income, open] = await Promise.all([
      this.prisma.financialEntry.aggregate({
        where: {
          clinicId: actor.clinicId,
          type: 'INCOME',
          canceledAt: null,
          ...((fromYmd || toYmd) && {
            date: { ...(fromYmd && { gte: new Date(`${fromYmd}T00:00:00Z`) }), ...(toYmd && { lt: new Date(`${toYmd}T00:00:00Z`) }) },
          }),
        },
        _sum: { amountCents: true },
      }),
      this.prisma.appointment.aggregate({
        where: {
          clinicId: actor.clinicId,
          ...((from || to) && { startsAt: { ...(from && { gte: new Date(from) }), ...(to && { lt: new Date(to) }) } }),
          status: { notIn: ['CANCELED', 'NO_SHOW'] },
          priceCents: { gt: 0 },
          packageId: null,
          financialEntries: { none: { canceledAt: null } },
        },
        _sum: { priceCents: true },
      }),
    ]);
    return { receivedCents: income._sum.amountCents ?? 0, toReceiveCents: open._sum.priceCents ?? 0 };
  }

  async finance(actor: AuthUser): Promise<DashboardFinance> {
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { timezone: true } });
    const monthStart = `${zonedParts(new Date(), clinic.timezone).ymd.slice(0, 7)}-01`;
    const firstMonth = addMonthsYmd(monthStart, -5);
    const nextMonth = addMonthsYmd(monthStart, 1);

    const [rows, open] = await Promise.all([
      this.prisma.$queryRaw<{ month: string; cents: bigint }[]>`
        SELECT to_char(date, 'YYYY-MM') AS month, SUM("amountCents")::bigint AS cents
        FROM "FinancialEntry"
        WHERE "clinicId" = ${actor.clinicId}::uuid AND type = 'INCOME' AND "canceledAt" IS NULL
          AND date >= ${firstMonth}::date AND date < ${nextMonth}::date
        GROUP BY 1`,
      this.prisma.appointment.aggregate({
        where: {
          clinicId: actor.clinicId,
          startsAt: { gte: zonedToUtc(monthStart, 0, clinic.timezone), lt: zonedToUtc(nextMonth, 0, clinic.timezone) },
          status: { notIn: ['CANCELED', 'NO_SHOW'] },
          priceCents: { gt: 0 },
          packageId: null,
          financialEntries: { none: { canceledAt: null } },
        },
        _sum: { priceCents: true },
      }),
    ]);

    const byMonth = new Map(rows.map((r) => [r.month, Number(r.cents)]));
    const months = Array.from({ length: 6 }, (_, i) => {
      const month = addMonthsYmd(firstMonth, i).slice(0, 7);
      return { month, incomeCents: byMonth.get(month) ?? 0 };
    });
    return { months, receivedCents: months[5].incomeCents, toReceiveCents: open._sum.priceCents ?? 0 };
  }
}
