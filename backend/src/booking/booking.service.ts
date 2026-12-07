import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AppointmentSource, AppointmentStatus, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { WaOutboxService } from '../whatsapp/wa-outbox.service';
import { assertNoOverlap, busyIntervals, serializable, Tx } from '../common/scheduling';
import { addDaysYmd, zonedParts, zonedToUtc } from '../common/timezone';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { syncPatientPackages } from '../patient-billing/packages';
import { CreateBookingDto } from './booking.dto';
import { computeSlots, Interval } from './slots';
import { LimitsService } from '../billing/limits.service';

/** Antecedência mínima para marcar pela internet. */
const MIN_LEAD_MINUTES = 120;
/** Até quantos dias à frente o paciente pode marcar. */
const MAX_DAYS_AHEAD = 60;
/**
 * Contra robôs que trocam de IP para lotar a agenda (o limite por IP sozinho não basta):
 * no máximo tantos agendamentos pela internet por hora na clínica, e tantos em aberto por telefone.
 */
const MAX_ONLINE_PER_CLINIC_PER_HOUR = 30;
const MAX_OPEN_ONLINE_PER_PHONE = 3;

export interface PublicClinic {
  name: string;
  timezone: string;
  /** A clínica recebe pagamentos online (Mercado Pago conectado). */
  acceptsPayments: boolean;
  professionals: { id: string; name: string; specialty: string | null; durations: DurationOption[]; needsApproval: boolean }[];
}

/** Duração que o paciente pode escolher e o valor dela. */
export interface DurationOption {
  minutes: 30 | 60;
  priceCents: number;
}

/** Durações oferecidas: só as que têm valor. Nenhuma: o paciente não escolhe e não há valor. */
function durationOptions(user: { bookingPrice30Cents: number | null; bookingPrice60Cents: number | null }): DurationOption[] {
  const options: DurationOption[] = [];
  if (user.bookingPrice30Cents && user.bookingPrice30Cents > 0) options.push({ minutes: 30, priceCents: user.bookingPrice30Cents });
  if (user.bookingPrice60Cents && user.bookingPrice60Cents > 0) options.push({ minutes: 60, priceCents: user.bookingPrice60Cents });
  return options;
}

export interface BookingConfirmation {
  startsAt: Date;
  endsAt: Date;
  professionalName: string;
  priceCents: number | null;
  /** Token da página /pagar quando o paciente escolheu pagar agora. */
  paymentToken: string | null;
  /** O profissional aprova antes: o horário fica reservado até ele decidir (pagamento só depois). */
  pendingApproval: boolean;
}

/**
 * Agendamento online pela página pública da clínica.
 * Rotas abertas: nunca devolvem dados de pacientes nem detalhes da agenda, só horários livres.
 */
@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly whatsapp: WaOutboxService,
    private readonly payments: PaymentsService,
    private readonly limits: LimitsService,
  ) {}

  async getClinic(slug: string): Promise<PublicClinic> {
    const clinic = await this.findClinic(slug);
    const professionals = await this.prisma.user.findMany({
      where: {
        clinicId: clinic.id,
        active: true,
        role: { in: [Role.ADMIN, Role.PROFESSIONAL] },
        availability: { some: {} },
      },
      select: { id: true, name: true, specialty: true, bookingPrice30Cents: true, bookingPrice60Cents: true, bookingNeedsApproval: true },
      orderBy: { name: 'asc' },
    });
    return {
      name: clinic.name,
      timezone: clinic.timezone,
      acceptsPayments: clinic.acceptsPayments,
      professionals: professionals.map((p) => ({
        id: p.id,
        name: p.name,
        specialty: p.specialty,
        durations: durationOptions(p),
        needsApproval: p.bookingNeedsApproval,
      })),
    };
  }

  async getSlots(slug: string, professionalId: string, ymd: string, minutes?: number): Promise<string[]> {
    const clinic = await this.findClinic(slug);
    const { slots } = await this.slotsFor(this.prisma, clinic, professionalId, ymd, minutes);
    return slots.map((s) => s.start.toISOString());
  }

  async book(slug: string, dto: CreateBookingDto, ip?: string): Promise<BookingConfirmation> {
    const clinic = await this.findClinic(slug);
    const startsAt = new Date(dto.startsAt);
    const ymd = zonedParts(startsAt, clinic.timezone).ymd;

    if (dto.website) {
      // Robô: fingimos sucesso para não ensinar a ele como contornar.
      this.logger.warn(`Agendamento descartado (honeypot) na clínica ${clinic.id}`);
      return { startsAt, endsAt: startsAt, professionalName: '', priceCents: null, paymentToken: null, pendingApproval: false };
    }

    await this.assertBookingLimits(clinic.id, dto.phone);

    const appointment = await serializable(this.prisma, async (tx) => {
      const { slots, option, needsApproval } = await this.slotsFor(tx, clinic, dto.professionalId, ymd, dto.minutes);
      const slot = slots.find((s) => s.start.getTime() === startsAt.getTime());
      if (!slot) throw new ConflictException('Este horário não está mais disponível. Escolha outro.');
      await assertNoOverlap(tx, dto.professionalId, slot.start, slot.end);

      const { patientId, warnings } = await this.findOrCreatePatient(tx, clinic.id, dto);
      const created = await tx.appointment.create({
        data: {
          clinicId: clinic.id,
          patientId,
          professionalId: dto.professionalId,
          startsAt: slot.start,
          endsAt: slot.end,
          source: AppointmentSource.ONLINE,
          status: needsApproval ? AppointmentStatus.PENDING : AppointmentStatus.SCHEDULED,
          // Com valor, o atendimento já entra como "A receber" (ou é pago agora pelo link).
          priceCents: option?.priceCents ?? null,
          // Divergências com o cadastro ficam para a clínica conferir (nunca aparecem na página pública).
          notes: warnings.length ? `Agendado pelo site — conferir: ${warnings.join(' ')}`.slice(0, 1000) : null,
        },
        select: {
          id: true,
          patientId: true,
          startsAt: true,
          endsAt: true,
          priceCents: true,
          status: true,
          professional: { select: { name: true, whatsappPhone: true } },
        },
      });
      await this.audit.log({ clinicId: clinic.id, action: 'ONLINE_BOOKING', entity: 'Appointment', entityId: created.id, ip });
      return created;
    });

    // Paciente com pacote: a sessão entra nele (e não há o que pagar agora).
    const pendingApproval = appointment.status === AppointmentStatus.PENDING;
    await syncPatientPackages(this.prisma, appointment.patientId);
    if (pendingApproval) await this.whatsapp.onBookingRequested(appointment.id);
    else await this.whatsapp.onBooked(appointment.id);
    // O profissional recebe o aviso pelo WhatsApp do sistema (sai alguns minutos depois, já com a situação do pagamento).
    await this.whatsapp.notifyProfessional(appointment.id);

    // A cobrança fica fora da transação: se falhar, o horário continua marcado (e "A receber").
    // Com aprovação, o pagamento só depois de aprovado (pelo link pessoal do paciente).
    let paymentToken: string | null = null;
    if (dto.payNow && !pendingApproval && appointment.priceCents && clinic.acceptsPayments) {
      paymentToken = await this.payments.createForOnlineBooking(clinic.id, appointment.id).catch((error: Error) => {
        this.logger.warn(`Cobrança do agendamento online não criada: ${error.message}`);
        return null;
      });
    }
    return {
      startsAt: appointment.startsAt,
      endsAt: appointment.endsAt,
      professionalName: appointment.professional.name,
      priceCents: appointment.priceCents,
      paymentToken,
      pendingApproval,
    };
  }

  // ---------- auxiliares ----------

  private async assertBookingLimits(clinicId: string, phone: string): Promise<void> {
    const lastHour = await this.prisma.appointment.count({
      where: { clinicId, source: AppointmentSource.ONLINE, createdAt: { gt: new Date(Date.now() - 3_600_000) } },
    });
    if (lastHour >= MAX_ONLINE_PER_CLINIC_PER_HOUR) {
      this.logger.warn(`Limite de agendamentos pela internet atingido na clínica ${clinicId}`);
      throw new HttpException('Muitos agendamentos pela internet neste momento. Tente de novo mais tarde ou fale com a clínica.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const openForPhone = await this.prisma.appointment.count({
      where: {
        clinicId,
        source: AppointmentSource.ONLINE,
        startsAt: { gt: new Date() },
        status: { in: [AppointmentStatus.PENDING, AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
        patient: { phone },
      },
    });
    if (openForPhone >= MAX_OPEN_ONLINE_PER_PHONE) {
      throw new HttpException(
        'Este telefone já tem agendamentos em aberto. Para marcar outro horário, fale com a clínica.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async findClinic(slug: string) {
    const clinic = await this.prisma.clinic.findFirst({
      where: { slug, onlineBookingEnabled: true },
      select: { id: true, name: true, timezone: true, mpAccessTokenEnc: true },
    });
    if (!clinic) throw new NotFoundException('Página de agendamento não encontrada');
    const { mpAccessTokenEnc, ...rest } = clinic;
    return { ...rest, acceptsPayments: !!mpAccessTokenEnc };
  }

  /** Horários livres do dia e a duração escolhida (com o valor), se o profissional oferece durações. */
  private async slotsFor(
    db: Tx,
    clinic: { id: string; timezone: string },
    professionalId: string,
    ymd: string,
    minutes?: number,
  ): Promise<{ slots: Interval[]; option: DurationOption | null; needsApproval: boolean }> {
    const today = zonedParts(new Date(), clinic.timezone).ymd;
    if (ymd < today || ymd > addDaysYmd(today, MAX_DAYS_AHEAD)) {
      throw new BadRequestException(`Escolha uma data entre hoje e os próximos ${MAX_DAYS_AHEAD} dias`);
    }

    const professional = await db.user.findFirst({
      where: { id: professionalId, clinicId: clinic.id, active: true, role: { in: [Role.ADMIN, Role.PROFESSIONAL] } },
      select: {
        bookingPrice30Cents: true,
        bookingPrice60Cents: true,
        bookingNeedsApproval: true,
        availability: { select: { weekday: true, startMinute: true, endMinute: true, slotMinutes: true } },
      },
    });
    if (!professional) throw new NotFoundException('Profissional não encontrado');
    const options = durationOptions(professional);
    const option = options.length > 0 ? (options.find((o) => o.minutes === minutes) ?? null) : null;
    if (options.length > 0 && !option) throw new BadRequestException('Escolha a duração do atendimento');

    const dayStart = zonedToUtc(ymd, 0, clinic.timezone);
    const dayEnd = zonedToUtc(addDaysYmd(ymd, 1), 0, clinic.timezone);
    // Sessões ativas e bloqueios de agenda (férias, feriados...) tiram os horários.
    const busy = await busyIntervals(db, clinic.id, professionalId, dayStart, dayEnd);

    const slots = computeSlots({
      ymd,
      timeZone: clinic.timezone,
      availability: professional.availability,
      busy,
      now: new Date(),
      minLeadMinutes: MIN_LEAD_MINUTES,
      durationMinutes: option?.minutes,
    });
    return { slots, option, needsApproval: professional.bookingNeedsApproval };
  }

  /**
   * Encontra o paciente pelo CPF (único na clínica) ou cria um novo, sem mudar nenhum cadastro existente:
   * quem agenda pela página pública não é identificado, então nada do cadastro é revelado nem alterado.
   * Diferenças entre o que foi digitado e o cadastro viram avisos para a clínica conferir.
   */
  private async findOrCreatePatient(tx: Tx, clinicId: string, dto: CreateBookingDto): Promise<{ patientId: string; warnings: string[] }> {
    const warnings: string[] = [];
    const select = { id: true, name: true, phone: true, birthDate: true, archivedAt: true, consentAt: true } as const;
    const birthDate = new Date(`${dto.birthDate}T00:00:00Z`);

    // 1) CPF já cadastrado. 2) Cadastro antigo sem CPF com o mesmo nome e telefone: recebe o CPF informado.
    let existing = await tx.patient.findFirst({ where: { clinicId, cpf: dto.cpf, anonymizedAt: null }, select });
    if (!existing) {
      existing = await tx.patient.findFirst({
        where: { clinicId, cpf: null, phone: dto.phone, name: { equals: dto.name, mode: 'insensitive' }, anonymizedAt: null },
        select,
      });
      if (existing) {
        await tx.patient.update({ where: { id: existing.id }, data: { cpf: dto.cpf } });
        warnings.push('CPF informado no site foi adicionado ao cadastro.');
      }
    }

    if (existing) {
      if (normalizeName(existing.name) !== normalizeName(dto.name)) warnings.push(`Nome informado: "${dto.name}" (no cadastro: "${existing.name}").`);
      if (existing.phone !== dto.phone) warnings.push(`Telefone informado: ${dto.phone} (no cadastro: ${existing.phone ?? 'nenhum'}).`);
      // Data de nascimento: completa o cadastro que não tinha; se já tinha outra, só avisa (não muda o cadastro).
      const recorded = existing.birthDate?.toISOString().slice(0, 10);
      if (recorded && recorded !== dto.birthDate) {
        warnings.push(`Nascimento informado: ${formatYmd(dto.birthDate)} (no cadastro: ${formatYmd(recorded)}).`);
      }
      // Só volta à lista se estava arquivado, para o novo atendimento aparecer.
      if (existing.archivedAt || !existing.consentAt || !recorded) {
        await tx.patient.update({
          where: { id: existing.id },
          data: { archivedAt: null, consentAt: existing.consentAt ?? new Date(), ...(!recorded && { birthDate }) },
        });
      }
      return { patientId: existing.id, warnings };
    }

    // Paciente novo: o mesmo celular pode ser de outra pessoa da família; não bloqueia, avisa.
    const samePhone = await tx.patient.findMany({ where: { clinicId, phone: dto.phone, anonymizedAt: null }, select: { name: true }, take: 3 });
    if (samePhone.length) warnings.push(`Telefone igual ao de: ${samePhone.map((p) => p.name).join(', ')}.`);
    // Paciente novo conta no limite do plano; quem já é paciente continua marcando normalmente.
    await this.limits.assertCanAddPatient(clinicId, { db: tx, public: true });
    const created = await tx.patient.create({
      data: {
        clinicId,
        name: dto.name,
        cpf: dto.cpf,
        phone: dto.phone,
        email: dto.email ?? null,
        birthDate,
        consentAt: new Date(),
        whatsappOptIn: dto.whatsappOptIn ?? false,
      },
      select: { id: true },
    });
    return { patientId: created.id, warnings };
  }
}

/** "2026-12-07" → "07/12/2026". */
function formatYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

/** "  joão  da SILVA " → "joao da silva", para comparar nomes sem acento, caixa ou espaços extras. */
function normalizeName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
