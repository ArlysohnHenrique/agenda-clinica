import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { assertNoOverlap, FREE_SLOT_STATUSES, serializable, Tx } from '../common/scheduling';
import { AppointmentSnapshot, GoogleService } from '../google/google.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAppointmentDto, ListAppointmentsQuery, UpdateAppointmentDto } from './appointments.dto';

const MAX_RANGE_DAYS = 62;
const MAX_DURATION_MINUTES = 12 * 60;

const appointmentSelect = {
  id: true,
  startsAt: true,
  endsAt: true,
  status: true,
  source: true,
  videoCall: true,
  meetingUrl: true,
  priceCents: true,
  notes: true,
  reminderSentAt: true,
  patient: { select: { id: true, name: true, phone: true } },
  professional: { select: { id: true, name: true, color: true } },
} satisfies Prisma.AppointmentSelect;

export type AppointmentView = Prisma.AppointmentGetPayload<{ select: typeof appointmentSelect }>;


@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly google: GoogleService,
  ) {}

  list(actor: AuthUser, query: ListAppointmentsQuery): Promise<AppointmentView[]> {
    const from = new Date(query.from);
    const to = new Date(query.to);
    if (to <= from || to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) {
      throw new BadRequestException(`Período inválido (máximo de ${MAX_RANGE_DAYS} dias)`);
    }

    // Profissionais veem apenas a própria agenda (princípio do menor privilégio).
    const professionalId = actor.role === Role.PROFESSIONAL ? actor.id : query.professionalId;

    return this.prisma.appointment.findMany({
      where: {
        clinicId: actor.clinicId,
        ...(professionalId && { professionalId }),
        startsAt: { lt: to },
        endsAt: { gt: from },
      },
      select: appointmentSelect,
      orderBy: { startsAt: 'asc' },
    });
  }

  /** Histórico de atendimentos de um paciente (profissional vê só os seus). */
  async listForPatient(actor: AuthUser, patientId: string): Promise<AppointmentView[]> {
    const patient = await this.prisma.patient.count({ where: { id: patientId, clinicId: actor.clinicId } });
    if (!patient) throw new NotFoundException('Paciente não encontrado');
    return this.prisma.appointment.findMany({
      where: {
        clinicId: actor.clinicId,
        patientId,
        ...(actor.role === Role.PROFESSIONAL && { professionalId: actor.id }),
      },
      select: appointmentSelect,
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
  }

  async create(actor: AuthUser, dto: CreateAppointmentDto): Promise<AppointmentView> {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    this.assertValidInterval(startsAt, endsAt);
    this.assertCanActFor(actor, dto.professionalId);

    const appointment = await serializable(this.prisma, async (tx) => {
      await this.assertPatientAvailable(tx, actor.clinicId, dto.patientId);
      await this.assertProfessionalValid(tx, actor.clinicId, dto.professionalId);
      await assertNoOverlap(tx, dto.professionalId, startsAt, endsAt);
      return tx.appointment.create({
        data: {
          clinicId: actor.clinicId,
          patientId: dto.patientId,
          professionalId: dto.professionalId,
          startsAt,
          endsAt,
          priceCents: dto.priceCents,
          notes: dto.notes,
          videoCall: dto.videoCall ?? false,
        },
        select: appointmentSelect,
      });
    });

    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE', entity: 'Appointment', entityId: appointment.id });
    return appointment;
  }

  async update(actor: AuthUser, id: string, dto: UpdateAppointmentDto): Promise<AppointmentView> {
    let before: AppointmentSnapshot | null = null;
    const appointment = await serializable(this.prisma, async (tx) => {
      const current = await tx.appointment.findFirst({ where: { id, clinicId: actor.clinicId } });
      if (!current) throw new NotFoundException('Agendamento não encontrado');
      this.assertCanActFor(actor, current.professionalId);
      before = current;

      const professionalId = dto.professionalId ?? current.professionalId;
      const patientId = dto.patientId ?? current.patientId;
      const startsAt = dto.startsAt ? new Date(dto.startsAt) : current.startsAt;
      const endsAt = dto.endsAt ? new Date(dto.endsAt) : current.endsAt;
      const status = dto.status ?? current.status;

      this.assertValidInterval(startsAt, endsAt);
      this.assertCanActFor(actor, professionalId);
      if (dto.patientId) await this.assertPatientAvailable(tx, actor.clinicId, patientId);
      if (dto.professionalId) await this.assertProfessionalValid(tx, actor.clinicId, professionalId);
      if (!FREE_SLOT_STATUSES.includes(status)) {
        await assertNoOverlap(tx, professionalId, startsAt, endsAt, id);
      }

      return tx.appointment.update({
        where: { id },
        data: {
          professionalId,
          patientId,
          startsAt,
          endsAt,
          status,
          videoCall: dto.videoCall,
          notes: dto.notes,
          priceCents: dto.priceCents,
          // Se mudou o horário, o lembrete precisa ser enviado de novo.
          ...(startsAt.getTime() !== current.startsAt.getTime() && { reminderSentAt: null, reminderError: null }),
        },
        select: appointmentSelect,
      });
    });

    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE', entity: 'Appointment', entityId: id });

    // Sala do Meet: acompanha remarcação, cancelamento e troca de profissional (sem bloquear a alteração).
    // (a variável é preenchida dentro da transação; o TypeScript não acompanha isso, daí a conversão)
    const snapshot = before as AppointmentSnapshot | null;
    if (snapshot?.googleEventId) {
      await this.google.syncAfterUpdate(snapshot);
      return this.prisma.appointment.findUniqueOrThrow({ where: { id }, select: appointmentSelect });
    }
    return appointment;
  }

  /** Cria (ou devolve) a sala do Google Meet exclusiva do atendimento. */
  createMeeting(actor: AuthUser, id: string): Promise<{ meetingUrl: string }> {
    return this.google.ensureMeeting(actor, id);
  }

  // ---------- regras ----------

  private assertValidInterval(startsAt: Date, endsAt: Date): void {
    const minutes = (endsAt.getTime() - startsAt.getTime()) / 60_000;
    if (minutes < 5 || minutes > MAX_DURATION_MINUTES) {
      throw new BadRequestException('O horário final deve ser de 5 minutos a 12 horas após o início');
    }
  }

  /** Profissional só agenda/edita para si mesmo; admin e recepção agendam para todos. */
  private assertCanActFor(actor: AuthUser, professionalId: string): void {
    if (actor.role === Role.PROFESSIONAL && professionalId !== actor.id) {
      throw new ForbiddenException('Você só pode gerenciar a sua própria agenda');
    }
  }

  private async assertPatientAvailable(tx: Tx, clinicId: string, patientId: string): Promise<void> {
    const patient = await tx.patient.findFirst({ where: { id: patientId, clinicId, anonymizedAt: null }, select: { archivedAt: true } });
    if (!patient) throw new BadRequestException('Paciente inválido');
    if (patient.archivedAt) throw new BadRequestException('Paciente arquivado');
  }

  private async assertProfessionalValid(tx: Tx, clinicId: string, professionalId: string): Promise<void> {
    const professional = await tx.user.findFirst({
      where: { id: professionalId, clinicId, active: true, role: { in: [Role.PROFESSIONAL, Role.ADMIN] } },
      select: { id: true },
    });
    if (!professional) throw new BadRequestException('Profissional inválido');
  }
}
