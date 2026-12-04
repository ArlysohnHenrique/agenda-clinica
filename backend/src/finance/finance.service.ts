import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EntryType, Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { zonedToUtc } from '../common/timezone';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEntryDto, ListEntriesQuery, UpdateEntryDto } from './finance.dto';
import { MonthlySummary, summarize } from './summary';

const MAX_RANGE_DAYS = 366;

const entrySelect = {
  id: true,
  type: true,
  amountCents: true,
  method: true,
  category: true,
  description: true,
  date: true,
  canceledAt: true,
  createdAt: true,
  patient: { select: { id: true, name: true } },
  professional: { select: { id: true, name: true } },
  appointment: { select: { id: true, startsAt: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.FinancialEntrySelect;

export type EntryView = Prisma.FinancialEntryGetPayload<{ select: typeof entrySelect }>;

export interface ReceiptView {
  entry: EntryView;
  clinicName: string;
  patientCpf: string | null;
}

const toDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

/**
 * Financeiro: entradas (recebimentos) e saídas (despesas).
 * - Recepção: registra e consulta recebimentos.
 * - Administrador: tudo, inclusive despesas, correções, cancelamentos e relatórios.
 * Lançamentos nunca são apagados, só cancelados; correções ficam registradas na auditoria.
 */
@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(actor: AuthUser, query: ListEntriesQuery): Promise<EntryView[]> {
    const from = toDate(query.from);
    const to = toDate(query.to);
    if (to < from || (to.getTime() - from.getTime()) / 86_400_000 > MAX_RANGE_DAYS) {
      throw new BadRequestException(`Período inválido (máximo de ${MAX_RANGE_DAYS} dias)`);
    }
    const type = actor.role === Role.ADMIN ? query.type : EntryType.INCOME;

    return this.prisma.financialEntry.findMany({
      where: {
        clinicId: actor.clinicId,
        date: { gte: from, lte: to },
        ...(type && { type }),
        ...(query.patientId && { patientId: query.patientId }),
        ...(!query.includeCanceled && { canceledAt: null }),
      },
      select: entrySelect,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });
  }

  async create(actor: AuthUser, dto: CreateEntryDto): Promise<EntryView> {
    if (dto.type === EntryType.EXPENSE && actor.role !== Role.ADMIN) {
      throw new ForbiddenException('Somente o administrador registra despesas');
    }
    const refs = await this.resolveReferences(actor, dto);

    const entry = await this.prisma.financialEntry.create({
      data: {
        clinicId: actor.clinicId,
        type: dto.type,
        amountCents: dto.amountCents,
        method: dto.method,
        category: dto.category,
        description: dto.description,
        date: toDate(dto.date),
        createdById: actor.id,
        ...refs,
      },
      select: entrySelect,
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE', entity: 'FinancialEntry', entityId: entry.id });
    return entry;
  }

  /** Corrige um lançamento ativo (valor, data, forma, categoria, descrição, profissional). */
  async update(actor: AuthUser, id: string, dto: UpdateEntryDto): Promise<EntryView> {
    const current = await this.prisma.financialEntry.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!current) throw new NotFoundException('Lançamento não encontrado');
    if (current.canceledAt) throw new BadRequestException('Lançamento cancelado não pode ser editado');

    let professionalId: string | null | undefined;
    if (dto.professionalId !== undefined) {
      if (current.type !== EntryType.INCOME || current.appointmentId) {
        throw new BadRequestException('O profissional deste lançamento não pode ser alterado');
      }
      if (dto.professionalId && !(await this.prisma.user.count({ where: { id: dto.professionalId, clinicId: actor.clinicId } }))) {
        throw new BadRequestException('Profissional inválido');
      }
      professionalId = dto.professionalId;
    }

    const entry = await this.prisma.financialEntry.update({
      where: { id },
      data: {
        amountCents: dto.amountCents,
        method: dto.method,
        category: dto.category,
        description: dto.description,
        date: dto.date ? toDate(dto.date) : undefined,
        professionalId,
      },
      select: entrySelect,
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE', entity: 'FinancialEntry', entityId: id });
    return entry;
  }

  async cancel(actor: AuthUser, id: string): Promise<EntryView> {
    const { count } = await this.prisma.financialEntry.updateMany({
      where: { id, clinicId: actor.clinicId, canceledAt: null },
      data: { canceledAt: new Date() },
    });
    if (!count) throw new NotFoundException('Lançamento não encontrado ou já cancelado');
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CANCEL', entity: 'FinancialEntry', entityId: id });
    return this.prisma.financialEntry.findUniqueOrThrow({ where: { id }, select: entrySelect });
  }

  async receipt(actor: AuthUser, id: string): Promise<ReceiptView> {
    const entry = await this.prisma.financialEntry.findFirst({
      where: { id, clinicId: actor.clinicId, type: EntryType.INCOME, canceledAt: null },
      select: { ...entrySelect, clinic: { select: { name: true } }, patient: { select: { id: true, name: true, cpf: true } } },
    });
    if (!entry) throw new NotFoundException('Recibo não encontrado');
    const { clinic, patient, ...rest } = entry;
    return {
      entry: { ...rest, patient: patient ? { id: patient.id, name: patient.name } : null },
      clinicName: clinic.name,
      patientCpf: patient?.cpf ?? null,
    };
  }

  async summary(actor: AuthUser, month: string): Promise<MonthlySummary> {
    const [year, mon] = month.split('-').map(Number);
    const firstDay = `${month}-01`;
    const nextMonth = new Date(Date.UTC(year, mon, 1)).toISOString().slice(0, 10);

    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { timezone: true } });
    const [entries, appointments] = await this.prisma.$transaction([
      this.prisma.financialEntry.findMany({
        where: { clinicId: actor.clinicId, canceledAt: null, date: { gte: toDate(firstDay), lt: toDate(nextMonth) } },
        select: { type: true, amountCents: true, method: true, category: true, date: true, professional: { select: { id: true, name: true } } },
      }),
      this.prisma.appointment.findMany({
        where: {
          clinicId: actor.clinicId,
          startsAt: { gte: zonedToUtc(firstDay, 0, clinic.timezone), lt: zonedToUtc(nextMonth, 0, clinic.timezone) },
        },
        select: { status: true },
      }),
    ]);
    return summarize(entries, appointments.map((a) => a.status));
  }

  /** Garante que paciente, atendimento e profissional são desta clínica e coerentes entre si. */
  private async resolveReferences(actor: AuthUser, dto: CreateEntryDto) {
    let patientId = dto.patientId;
    let professionalId = dto.professionalId;

    if (dto.appointmentId) {
      const appointment = await this.prisma.appointment.findFirst({
        where: { id: dto.appointmentId, clinicId: actor.clinicId },
        select: { patientId: true, professionalId: true },
      });
      if (!appointment) throw new BadRequestException('Atendimento inválido');
      if ((patientId && patientId !== appointment.patientId) || (professionalId && professionalId !== appointment.professionalId)) {
        throw new BadRequestException('Paciente ou profissional não correspondem ao atendimento');
      }
      patientId = appointment.patientId;
      professionalId = appointment.professionalId;
    }
    if (patientId && !(await this.prisma.patient.count({ where: { id: patientId, clinicId: actor.clinicId } }))) {
      throw new BadRequestException('Paciente inválido');
    }
    if (professionalId && !(await this.prisma.user.count({ where: { id: professionalId, clinicId: actor.clinicId } }))) {
      throw new BadRequestException('Profissional inválido');
    }
    return { patientId, professionalId, appointmentId: dto.appointmentId };
  }
}
