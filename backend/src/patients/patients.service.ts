import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePatientDto, ListPatientsQuery, UpdatePatientDto } from './patients.dto';
import { LimitsService } from '../billing/limits.service';

const patientSelect = {
  id: true,
  name: true,
  cpf: true,
  birthDate: true,
  phone: true,
  email: true,
  notes: true,
  consentAt: true,
  whatsappOptIn: true,
  waPrefs: true,
  anonymizedAt: true,
  archivedAt: true,
  sessionPriceCents: true,
  billingMode: true,
  billingDay: true,
  createdAt: true,
} satisfies Prisma.PatientSelect;

export type PatientView = Prisma.PatientGetPayload<{ select: typeof patientSelect }>;

/** Dados do DTO já no formato do banco (data de nascimento como Date). */
type PatientData = Omit<UpdatePatientDto, 'birthDate' | 'consent' | 'waPrefs'> & {
  birthDate?: Date | null;
  consentAt?: Date | null;
  waPrefs?: Prisma.InputJsonValue | typeof Prisma.DbNull;
};

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

@Injectable()
export class PatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly limits: LimitsService,
  ) {}

  async list(actor: AuthUser, query: ListPatientsQuery): Promise<Paginated<PatientView>> {
    const search = query.q?.trim();
    const digits = search?.replace(/\D/g, '');

    const where: Prisma.PatientWhereInput = {
      clinicId: actor.clinicId,
      archivedAt: query.archived ? { not: null } : null,
      ...(search && {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          ...(digits ? [{ cpf: { contains: digits } }, { phone: { contains: digits } }] : []),
        ],
      }),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.patient.findMany({
        where,
        select: patientSelect,
        orderBy: { name: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.patient.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async get(actor: AuthUser, id: string): Promise<PatientView> {
    const patient = await this.prisma.patient.findFirst({
      where: { id, clinicId: actor.clinicId },
      select: patientSelect,
    });
    if (!patient) throw new NotFoundException('Paciente não encontrado');
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'VIEW', entity: 'Patient', entityId: id });
    return patient;
  }

  async create(actor: AuthUser, dto: CreatePatientDto): Promise<PatientView> {
    await this.limits.assertCanAddPatient(actor.clinicId);
    const patient = await this.withCpfConflict(actor, dto.cpf, () =>
      this.prisma.patient.create({
        data: { ...this.toData(dto), name: dto.name, clinicId: actor.clinicId },
        select: patientSelect,
      }),
    );
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE', entity: 'Patient', entityId: patient.id });
    return patient;
  }

  async update(actor: AuthUser, id: string, dto: UpdatePatientDto): Promise<PatientView> {
    const current = await this.ensureInClinic(actor, id);
    const data = this.toData(dto);
    // Mantém a data original do consentimento quando ele apenas continua marcado.
    if (dto.consent === true && current.consentAt) data.consentAt = current.consentAt;
    const patient = await this.withCpfConflict(actor, dto.cpf, () => this.prisma.patient.update({ where: { id }, data, select: patientSelect }));
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE', entity: 'Patient', entityId: id });
    return patient;
  }

  /** Arquiva (não apaga): o histórico de atendimentos precisa ser preservado. */
  async setArchived(actor: AuthUser, id: string, archived: boolean): Promise<PatientView> {
    await this.ensureInClinic(actor, id);
    if (!archived) {
      const current = await this.prisma.patient.findUniqueOrThrow({ where: { id }, select: { archivedAt: true } });
      // Voltar à lista ativa conta no limite de pacientes do plano.
      if (current.archivedAt) await this.limits.assertCanAddPatient(actor.clinicId);
    }
    const patient = await this.prisma.patient.update({
      where: { id },
      data: { archivedAt: archived ? new Date() : null },
      select: patientSelect,
    });
    await this.audit.log({
      clinicId: actor.clinicId,
      userId: actor.id,
      action: archived ? 'ARCHIVE' : 'UNARCHIVE',
      entity: 'Patient',
      entityId: id,
    });
    return patient;
  }

  private toData(dto: UpdatePatientDto): PatientData {
    const { birthDate, consent, waPrefs, ...rest } = dto;
    // Só as escolhas feitas (true/false) são guardadas; nenhuma = segue a clínica.
    const prefs = waPrefs ? Object.fromEntries(Object.entries(waPrefs).filter(([, v]) => typeof v === 'boolean')) : null;
    return {
      ...rest,
      ...(waPrefs !== undefined && { waPrefs: prefs && Object.keys(prefs).length ? prefs : Prisma.DbNull }),
      ...(birthDate !== undefined && { birthDate: birthDate ? new Date(birthDate) : null }),
      ...(consent !== undefined && { consentAt: consent ? new Date() : null }),
    };
  }

  private async ensureInClinic(actor: AuthUser, id: string): Promise<{ consentAt: Date | null }> {
    // Pacientes anonimizados (LGPD) não podem mais ser alterados.
    const patient = await this.prisma.patient.findFirst({
      where: { id, clinicId: actor.clinicId, anonymizedAt: null },
      select: { consentAt: true },
    });
    if (!patient) throw new NotFoundException('Paciente não encontrado');
    return patient;
  }

  /**
   * CPF repetido na clínica. Se for de um paciente ARQUIVADO (o botão de "remover" da lista arquiva, não apaga,
   * para preservar o histórico), avisa e devolve o id para a tela oferecer reativar o cadastro antigo.
   */
  private async withCpfConflict<T>(actor: AuthUser, cpf: string | null | undefined, operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = cpf
          ? await this.prisma.patient.findFirst({ where: { clinicId: actor.clinicId, cpf }, select: { id: true, name: true, archivedAt: true } })
          : null;
        if (existing?.archivedAt) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            message: `Este CPF é do paciente arquivado ${existing.name}. Reative o cadastro dele (o histórico é mantido).`,
            archivedPatientId: existing.id,
          });
        }
        throw new ConflictException('Já existe um paciente com este CPF');
      }
      throw error;
    }
  }
}
