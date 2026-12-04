import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AppointmentStatus, Prisma, Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { assertNoOverlap, FREE_SLOT_STATUSES, hasOverlap, serializable, Tx } from '../common/scheduling';
import { addDaysYmd, addMonthsYmd, zonedParts, zonedToUtc } from '../common/timezone';
import { AppointmentSnapshot, GoogleService } from '../google/google.service';
import { SendNowResult, WaOutboxService } from '../whatsapp/wa-outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { syncPatientPackages } from '../patient-billing/packages';
import { AppointmentsSummaryQuery, CreateAppointmentDto, CreateAppointmentSeriesDto, ListAppointmentsQuery, RepeatFrequency, UpdateAppointmentDto } from './appointments.dto';

const MAX_RANGE_DAYS = 62;
const MAX_DURATION_MINUTES = 12 * 60;
const MAX_MONTHLY_REPEATS = 24;
/** Atendimentos de uma série que "Cancelar esta e as próximas" alcança. */
const OPEN_STATUSES: AppointmentStatus[] = [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED];

/** Números da tela Início num período (ou desde sempre). */
export interface AppointmentsSummary {
  /** Atendimentos que valem (sem cancelados e faltas). */
  appointments: number;
  confirmed: number;
  completed: number;
  canceled: number;
  rescheduled: number;
  /** No período: pacientes diferentes atendidos ou marcados. Desde sempre: pacientes ativos do cadastro. */
  patients: number;
}

export interface SeriesResult {
  created: AppointmentView[];
  /** Horários pulados por já estarem ocupados (texto no fuso da clínica). */
  skipped: string[];
}

/** Datas da série no fuso da clínica: o horário local se mantém (ex.: sempre às 14h). */
export function seriesStarts(first: Date, frequency: RepeatFrequency, count: number, timeZone: string): Date[] {
  const { ymd, minuteOfDay } = zonedParts(first, timeZone);
  return Array.from({ length: count }, (_, i) => {
    const day = frequency === 'MONTHLY' ? addMonthsYmd(ymd, i) : addDaysYmd(ymd, i * (frequency === 'WEEKLY' ? 7 : 14));
    return zonedToUtc(day, minuteOfDay, timeZone);
  });
}

function formatLocal(instant: Date, timeZone: string): string {
  const { ymd, minuteOfDay } = zonedParts(instant, timeZone);
  const [y, m, d] = ymd.split('-');
  const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, '0');
  const mm = String(minuteOfDay % 60).padStart(2, '0');
  return `${d}/${m}/${y} às ${hh}:${mm}`;
}

const appointmentSelect = {
  id: true,
  startsAt: true,
  endsAt: true,
  status: true,
  source: true,
  videoCall: true,
  seriesId: true,
  meetingUrl: true,
  priceCents: true,
  paymentMethod: true,
  notes: true,
  reminderSentAt: true,
  patientReply: true,
  patientRepliedAt: true,
  patient: { select: { id: true, name: true, phone: true, billingMode: true } },
  professional: { select: { id: true, name: true, color: true } },
  // Recebimento ativo ligado ao atendimento: se existir, está "Pago"; senão, "A receber".
  financialEntries: { where: { type: 'INCOME', canceledAt: null }, select: { id: true }, take: 1 },
  // Sessão coberta por pacote (pago ou não) ou incluída numa mensalidade em aberto.
  package: { select: { id: true, sessions: true, paidAt: true } },
  paymentItems: { where: { payment: { status: 'PENDING' } }, select: { payment: { select: { period: true } } }, take: 1 },
} satisfies Prisma.AppointmentSelect;

export type AppointmentView = Prisma.AppointmentGetPayload<{ select: typeof appointmentSelect }>;


@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly google: GoogleService,
    private readonly whatsapp: WaOutboxService,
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

  /** Números da tela Início: do período (atendimentos que começam nele) ou desde sempre. */
  async summary(actor: AuthUser, query: AppointmentsSummaryQuery): Promise<AppointmentsSummary> {
    if (!query.from !== !query.to) throw new BadRequestException('Informe o início e o fim do período');
    const from = query.from ? new Date(query.from) : null;
    const to = query.to ? new Date(query.to) : null;
    if (from && to && to <= from) throw new BadRequestException('Período inválido');

    const where: Prisma.AppointmentWhereInput = {
      clinicId: actor.clinicId,
      // Profissionais veem apenas os números da própria agenda.
      ...(actor.role === Role.PROFESSIONAL && { professionalId: actor.id }),
      ...(from && to && { startsAt: { gte: from, lt: to } }),
    };
    const notCanceled = { status: { notIn: [AppointmentStatus.CANCELED, AppointmentStatus.NO_SHOW] } };
    const [byStatus, rescheduled, patients] = await Promise.all([
      this.prisma.appointment.groupBy({ by: ['status'], where, _count: { _all: true } }),
      this.prisma.appointment.count({ where: { ...where, rescheduledAt: { not: null } } }),
      from
        ? this.prisma.appointment.findMany({ where: { ...where, ...notCanceled }, distinct: ['patientId'], select: { patientId: true } }).then((r) => r.length)
        : this.prisma.patient.count({ where: { clinicId: actor.clinicId, archivedAt: null } }),
    ]);
    const count = (status: AppointmentStatus) => byStatus.find((s) => s.status === status)?._count._all ?? 0;
    return {
      appointments: count(AppointmentStatus.SCHEDULED) + count(AppointmentStatus.CONFIRMED) + count(AppointmentStatus.COMPLETED),
      confirmed: count(AppointmentStatus.CONFIRMED),
      completed: count(AppointmentStatus.COMPLETED),
      canceled: count(AppointmentStatus.CANCELED),
      rescheduled,
      patients,
    };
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
      const patient = await this.assertPatientAvailable(tx, actor.clinicId, dto.patientId);
      await this.assertProfessionalValid(tx, actor.clinicId, dto.professionalId);
      await assertNoOverlap(tx, dto.professionalId, startsAt, endsAt);
      return tx.appointment.create({
        data: {
          clinicId: actor.clinicId,
          patientId: dto.patientId,
          professionalId: dto.professionalId,
          startsAt,
          endsAt,
          // Sem valor informado: usa o valor da sessão do paciente.
          priceCents: dto.priceCents ?? patient.sessionPriceCents,
          paymentMethod: dto.paymentMethod,
          notes: dto.notes,
          videoCall: dto.videoCall ?? false,
        },
        select: { id: true },
      });
    });

    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE', entity: 'Appointment', entityId: appointment.id });
    await syncPatientPackages(this.prisma, dto.patientId);
    await this.whatsapp.onBooked(appointment.id);
    return this.prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id }, select: appointmentSelect });
  }

  /** "Repetir": cria o primeiro atendimento e as repetições de uma vez, todos ligados pelo mesmo seriesId. */
  async createSeries(actor: AuthUser, dto: CreateAppointmentSeriesDto): Promise<SeriesResult> {
    const firstStart = new Date(dto.startsAt);
    const firstEnd = new Date(dto.endsAt);
    this.assertValidInterval(firstStart, firstEnd);
    this.assertCanActFor(actor, dto.professionalId);
    if (dto.frequency === 'MONTHLY' && dto.count > MAX_MONTHLY_REPEATS) {
      throw new BadRequestException(`Na repetição mensal, o máximo é ${MAX_MONTHLY_REPEATS} atendimentos (2 anos)`);
    }

    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { timezone: true } });
    const duration = firstEnd.getTime() - firstStart.getTime();
    const starts = seriesStarts(firstStart, dto.frequency, dto.count, clinic.timezone);
    const seriesId = randomUUID();

    const result = await serializable(this.prisma, async (tx) => {
      const patient = await this.assertPatientAvailable(tx, actor.clinicId, dto.patientId);
      await this.assertProfessionalValid(tx, actor.clinicId, dto.professionalId);

      const free: Date[] = [];
      const busy: Date[] = [];
      for (const start of starts) {
        if (await hasOverlap(tx, dto.professionalId, start, new Date(start.getTime() + duration))) busy.push(start);
        else free.push(start);
      }
      const skipped = busy.map((d) => formatLocal(d, clinic.timezone));
      if (free.length === 0) throw new ConflictException('Todos os horários da repetição já estão ocupados');
      if (busy.length > 0 && !dto.skipConflicts) {
        throw new ConflictException(`O profissional já tem atendimento em: ${skipped.join('; ')}. Escolha outro horário ou marque "Pular horários ocupados".`);
      }

      await tx.appointment.createMany({
        data: free.map((start) => ({
          clinicId: actor.clinicId,
          patientId: dto.patientId,
          professionalId: dto.professionalId,
          startsAt: start,
          endsAt: new Date(start.getTime() + duration),
          priceCents: dto.priceCents ?? patient.sessionPriceCents,
          paymentMethod: dto.paymentMethod,
          notes: dto.notes,
          videoCall: dto.videoCall ?? false,
          seriesId,
        })),
      });
      return { skipped };
    });

    await syncPatientPackages(this.prisma, dto.patientId);
    const created = await this.prisma.appointment.findMany({ where: { seriesId }, select: appointmentSelect, orderBy: { startsAt: 'asc' } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE_SERIES', entity: 'Appointment', entityId: created[0].id });
    await this.whatsapp.onBooked(created[0].id);
    return { created, skipped: result.skipped };
  }

  /** Cancela este atendimento e os próximos da mesma série que ainda estão marcados. */
  async cancelFollowing(actor: AuthUser, id: string): Promise<{ canceled: number }> {
    const current = await this.prisma.appointment.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!current) throw new NotFoundException('Agendamento não encontrado');
    this.assertCanActFor(actor, current.professionalId);
    if (!current.seriesId) throw new BadRequestException('Este atendimento não faz parte de uma repetição');

    const where = { clinicId: actor.clinicId, seriesId: current.seriesId, startsAt: { gte: current.startsAt }, status: { in: OPEN_STATUSES } };
    const affected = await this.prisma.appointment.findMany({ where });
    const { count } = await this.prisma.appointment.updateMany({ where: { id: { in: affected.map((a) => a.id) } }, data: { status: AppointmentStatus.CANCELED } });

    // Salas do Meet desses atendimentos são apagadas (sem bloquear o cancelamento).
    for (const snapshot of affected.filter((a) => a.googleEventId)) await this.google.syncAfterUpdate(snapshot);
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CANCEL_SERIES', entity: 'Appointment', entityId: id });
    await syncPatientPackages(this.prisma, current.patientId);
    const first = affected.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
    if (first) await this.whatsapp.onCanceled(first.id, affected.length > 1);
    return { canceled: count };
  }

  async update(actor: AuthUser, id: string, dto: UpdateAppointmentDto): Promise<AppointmentView> {
    let before: AppointmentSnapshot | null = null;
    let previousPatient = '';
    const appointment = await serializable(this.prisma, async (tx) => {
      const current = await tx.appointment.findFirst({ where: { id, clinicId: actor.clinicId } });
      if (!current) throw new NotFoundException('Agendamento não encontrado');
      this.assertCanActFor(actor, current.professionalId);
      before = current;
      previousPatient = current.patientId;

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
          paymentMethod: dto.paymentMethod,
          // Se mudou o horário: é uma remarcação, e o lembrete precisa ser enviado de novo.
          // A resposta do paciente pelo WhatsApp valia para o horário antigo.
          ...(startsAt.getTime() !== current.startsAt.getTime() && {
            reminderSentAt: null,
            reminderError: null,
            rescheduledAt: new Date(),
            patientReply: null,
            patientRepliedAt: null,
          }),
        },
        select: appointmentSelect,
      });
    });

    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE', entity: 'Appointment', entityId: id });
    // Cancelou, "descancelou" ou trocou de paciente: as vagas dos pacotes se ajustam.
    await syncPatientPackages(this.prisma, appointment.patient.id);
    if (previousPatient && previousPatient !== appointment.patient.id) await syncPatientPackages(this.prisma, previousPatient);

    // Aviso ao paciente pelo WhatsApp: cancelou (estava marcado) ou mudou o horário.
    const previous = before as AppointmentSnapshot | null;
    if (previous) {
      const wasOpen = OPEN_STATUSES.includes(previous.status);
      if (wasOpen && appointment.status === AppointmentStatus.CANCELED) await this.whatsapp.onCanceled(id);
      else if (OPEN_STATUSES.includes(appointment.status) && appointment.startsAt.getTime() !== previous.startsAt.getTime()) {
        await this.whatsapp.onRescheduled(id);
      }
    }

    // Sala do Meet: acompanha remarcação, cancelamento e troca de profissional (sem bloquear a alteração).
    // (a variável é preenchida dentro da transação; o TypeScript não acompanha isso, daí a conversão)
    const snapshot = before as AppointmentSnapshot | null;
    if (snapshot?.googleEventId) await this.google.syncAfterUpdate(snapshot);
    return this.prisma.appointment.findUniqueOrThrow({ where: { id }, select: appointmentSelect });
  }

  /** Cria (ou devolve) a sala do Google Meet exclusiva do atendimento. */
  createMeeting(actor: AuthUser, id: string): Promise<{ meetingUrl: string }> {
    return this.google.ensureMeeting(actor, id);
  }

  /** Manda ao paciente, pelo WhatsApp do sistema, o link da sala ou um lembrete (botões do agendamento). */
  async sendWhatsApp(actor: AuthUser, id: string, what: 'meeting-link' | 'reminder'): Promise<SendNowResult> {
    const appointment = await this.prisma.appointment.findFirst({ where: { id, clinicId: actor.clinicId }, select: { id: true, professionalId: true } });
    if (!appointment) throw new NotFoundException('Agendamento não encontrado');
    this.assertCanActFor(actor, appointment.professionalId);
    const result = what === 'meeting-link' ? await this.whatsapp.sendMeetingLink(id) : await this.whatsapp.sendReminderNow(id);
    if (result.sent) {
      const action = what === 'meeting-link' ? 'WHATSAPP_MEETING_LINK_SENT' : 'WHATSAPP_REMINDER_SENT';
      await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action, entity: 'Appointment', entityId: id });
    }
    return result;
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

  private async assertPatientAvailable(tx: Tx, clinicId: string, patientId: string): Promise<{ sessionPriceCents: number | null }> {
    const patient = await tx.patient.findFirst({ where: { id: patientId, clinicId, anonymizedAt: null }, select: { archivedAt: true, sessionPriceCents: true } });
    if (!patient) throw new BadRequestException('Paciente inválido');
    if (patient.archivedAt) throw new BadRequestException('Paciente arquivado');
    return patient;
  }

  private async assertProfessionalValid(tx: Tx, clinicId: string, professionalId: string): Promise<void> {
    const professional = await tx.user.findFirst({
      where: { id: professionalId, clinicId, active: true, role: { in: [Role.PROFESSIONAL, Role.ADMIN] } },
      select: { id: true },
    });
    if (!professional) throw new BadRequestException('Profissional inválido');
  }
}
