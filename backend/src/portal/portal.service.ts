import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppointmentStatus, Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { randomToken } from '../common/crypto';
import { assertNoOverlap, busyIntervals, serializable } from '../common/scheduling';
import { addDaysYmd, zonedParts, zonedToUtc } from '../common/timezone';
import { computeSlots } from '../booking/slots';
import { Env } from '../config/env';
import { FORM_DEFS } from '../forms/form-defs';
import { AppointmentSnapshot, GoogleService } from '../google/google.service';
import { syncPatientPackages } from '../patient-billing/packages';
import { chargeTitle, PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { WaitlistService } from '../waitlist/waitlist.service';
import { SendNowResult, WaOutboxService } from '../whatsapp/wa-outbox.service';
import { ensurePortalToken, portalUrl } from './portal-token';

const HOUR = 3_600_000;
/** O paciente remarca ou cancela pelo link até tantas horas antes da sessão. */
export const CHANGE_DEADLINE_HOURS = 24;
/** Novo horário: pelo menos 2 horas à frente, até 60 dias. */
const MIN_LEAD_MINUTES = 120;
const MAX_DAYS_AHEAD = 60;
const OPEN: AppointmentStatus[] = [AppointmentStatus.PENDING, AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED];

/** Situação do pagamento da sessão, do ponto de vista do paciente. */
export type PortalPaymentState = 'PAID' | 'PACKAGE' | 'MONTHLY' | 'DUE' | 'NONE';

export interface PortalSession {
  id: string;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  professionalName: string;
  professionalWhatsapp: string | null;
  videoCall: boolean;
  meetingUrl: string | null;
  /** Ainda dá para remarcar ou cancelar pelo link (até 24 h antes). */
  canChange: boolean;
  payment: PortalPaymentState;
  priceCents: number | null;
}

export interface PortalView {
  clinicName: string;
  timezone: string;
  patientFirstName: string;
  changeDeadlineHours: number;
  sessions: PortalSession[];
  /** Mensalidades e pacotes em aberto. */
  charges: { title: string; baseCents: number; url: string }[];
  /** Formulários para responder. */
  forms: { title: string; url: string }[];
  /** Horários livres da lista de espera (quem marcar primeiro leva). */
  offers: { id: string; startsAt: Date; endsAt: Date; professionalName: string }[];
}

const sessionSelect = {
  id: true,
  startsAt: true,
  endsAt: true,
  status: true,
  videoCall: true,
  meetingUrl: true,
  priceCents: true,
  packageId: true,
  professional: { select: { name: true, docName: true, whatsappPhone: true } },
  financialEntries: { where: { type: 'INCOME', canceledAt: null }, select: { id: true }, take: 1 },
  payments: { where: { status: 'PAID' }, select: { id: true }, take: 1 },
  paymentItems: { where: { payment: { status: { in: ['PENDING', 'PAID'] } } }, select: { paymentId: true }, take: 1 },
} satisfies Prisma.AppointmentSelect;

/**
 * Link pessoal do paciente (/paciente/<token>): sem senha, como um link de convite. Mostra só os dados do próprio
 * paciente: próximas sessões, cobranças e formulários em aberto, e os horários da lista de espera.
 * A equipe pode gerar outro link (o anterior para de funcionar).
 */
@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    private readonly payments: PaymentsService,
    private readonly google: GoogleService,
    private readonly whatsapp: WaOutboxService,
    private readonly waitlist: WaitlistService,
  ) {}

  // ---------- equipe ----------

  async getLink(actor: AuthUser, patientId: string): Promise<{ url: string }> {
    await this.ensurePatient(actor, patientId);
    return { url: this.url(await ensurePortalToken(this.prisma, patientId)) };
  }

  async resetLink(actor: AuthUser, patientId: string): Promise<{ url: string }> {
    await this.ensurePatient(actor, patientId);
    const token = randomToken(32);
    await this.prisma.patient.update({ where: { id: patientId }, data: { portalToken: token } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'RESET_PORTAL_LINK', entity: 'Patient', entityId: patientId });
    return { url: this.url(token) };
  }

  async sendLink(actor: AuthUser, patientId: string): Promise<SendNowResult & { url: string }> {
    const { url } = await this.getLink(actor, patientId);
    const result = await this.whatsapp.sendPortalLink(patientId);
    if (result.sent) await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'WHATSAPP_PORTAL_SENT', entity: 'Patient', entityId: patientId });
    return { ...result, url };
  }

  // ---------- página do paciente ----------

  async view(token: string): Promise<PortalView> {
    const patient = await this.findByToken(token);
    const now = new Date();
    const frontend = this.config.get('FRONTEND_URL', { infer: true });
    const acceptsPayments = !!patient.clinic.mpAccessTokenEnc;
    const [sessions, charges, forms, offers] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { patientId: patient.id, status: { in: OPEN }, endsAt: { gt: now } },
        select: sessionSelect,
        orderBy: { startsAt: 'asc' },
        take: 30,
      }),
      this.prisma.payment.findMany({
        where: { patientId: patient.id, kind: { in: ['MONTHLY', 'PACKAGE'] }, status: 'PENDING', expiresAt: { gt: now } },
        select: { baseCents: true, token: true, kind: true, period: true, package: { select: { sessions: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.formRequest.findMany({
        where: { patientId: patient.id, status: 'PENDING', expiresAt: { gt: now } },
        select: { kind: true, token: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.waitlist.openOffersFor(patient.id, now),
    ]);
    const professionals = offers.length
      ? await this.prisma.user.findMany({ where: { id: { in: offers.map((o) => o.professionalId) } }, select: { id: true, name: true, docName: true } })
      : [];
    return {
      clinicName: patient.clinic.name,
      timezone: patient.clinic.timezone,
      patientFirstName: patient.name.trim().split(/\s+/)[0],
      changeDeadlineHours: CHANGE_DEADLINE_HOURS,
      sessions: sessions.map((s) => ({
        id: s.id,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        status: s.status,
        professionalName: s.professional.docName ?? s.professional.name,
        professionalWhatsapp: s.professional.whatsappPhone,
        videoCall: s.videoCall,
        meetingUrl: s.videoCall && s.status !== AppointmentStatus.PENDING ? s.meetingUrl : null,
        canChange: this.canChange(s, now),
        payment: paymentState(s, patient.billingMode, acceptsPayments),
        priceCents: s.priceCents,
      })),
      charges: charges.map((c) => ({ title: chargeTitle(c) ?? 'Cobrança', baseCents: c.baseCents, url: `${frontend}/pagar/${c.token}` })),
      forms: forms.map((f) => ({ title: FORM_DEFS[f.kind].title, url: `${frontend}/formulario/${f.token}` })),
      offers: offers.map((o) => {
        const p = professionals.find((x) => x.id === o.professionalId);
        return { id: o.id, startsAt: o.startsAt, endsAt: o.endsAt, professionalName: p ? (p.docName ?? p.name) : '' };
      }),
    };
  }

  /** Horários livres do mesmo profissional, com a mesma duração, para remarcar a sessão. */
  async slots(token: string, appointmentId: string, ymd: string): Promise<string[]> {
    const patient = await this.findByToken(token);
    const session = await this.ownSession(patient.id, appointmentId);
    this.assertCanChange(session);
    const today = zonedParts(new Date(), patient.clinic.timezone).ymd;
    if (ymd < today || ymd > addDaysYmd(today, MAX_DAYS_AHEAD)) throw new BadRequestException(`Escolha uma data entre hoje e os próximos ${MAX_DAYS_AHEAD} dias`);
    const slots = await this.freeSlots(this.prisma, patient.clinicId, patient.clinic.timezone, session, ymd);
    return slots.map((s) => s.start.toISOString());
  }

  async reschedule(token: string, appointmentId: string, startsAtIso: string): Promise<void> {
    const patient = await this.findByToken(token);
    const startsAt = new Date(startsAtIso);
    let before: AppointmentSnapshot | null = null;
    await serializable(this.prisma, async (tx) => {
      const session = await tx.appointment.findFirst({ where: { id: appointmentId, patientId: patient.id } });
      if (!session) throw new NotFoundException('Sessão não encontrada');
      this.assertCanChange(session);
      before = session;
      const ymd = zonedParts(startsAt, patient.clinic.timezone).ymd;
      const slot = (await this.freeSlots(tx, patient.clinicId, patient.clinic.timezone, session, ymd)).find((s) => s.start.getTime() === startsAt.getTime());
      if (!slot) throw new ConflictException('Este horário não está mais disponível. Escolha outro.');
      await assertNoOverlap(tx, session.professionalId, slot.start, slot.end, session.id);
      await tx.appointment.update({
        where: { id: session.id },
        data: {
          startsAt: slot.start,
          endsAt: slot.end,
          // Confirmada antes vale para o horário antigo: volta a "Agendado". Pedido aguardando aprovação continua aguardando.
          status: session.status === AppointmentStatus.PENDING ? AppointmentStatus.PENDING : AppointmentStatus.SCHEDULED,
          rescheduledAt: new Date(),
          reminderSentAt: null,
          reminderError: null,
          patientReply: null,
          patientRepliedAt: null,
        },
      });
    });
    await this.audit.log({ clinicId: patient.clinicId, action: 'PORTAL_RESCHEDULE', entity: 'Appointment', entityId: appointmentId });
    const snapshot = before as AppointmentSnapshot | null;
    if (snapshot?.googleEventId) await this.google.syncAfterUpdate(snapshot);
    if (snapshot?.status !== AppointmentStatus.PENDING) await this.whatsapp.onRescheduled(appointmentId);
  }

  async cancel(token: string, appointmentId: string): Promise<void> {
    const patient = await this.findByToken(token);
    const session = await this.ownSession(patient.id, appointmentId);
    this.assertCanChange(session);
    const now = new Date();
    const full = await this.prisma.appointment.findUniqueOrThrow({ where: { id: session.id } });
    const { count } = await this.prisma.appointment.updateMany({
      where: { id: session.id, status: { in: OPEN } },
      // patientReply CANCELED: a mensagem "a clínica cancelou" não sai (foi o próprio paciente).
      data: { status: AppointmentStatus.CANCELED, patientReply: 'CANCELED', patientRepliedAt: now },
    });
    if (!count) throw new BadRequestException('Esta sessão não está mais marcada');
    await this.audit.log({ clinicId: patient.clinicId, action: 'PORTAL_CANCEL', entity: 'Appointment', entityId: appointmentId });
    if (full.googleEventId) await this.google.syncAfterUpdate(full);
    await syncPatientPackages(this.prisma, patient.id);
  }

  /** Paga a sessão: cria (ou reaproveita) a cobrança e devolve o link da página de pagamento. */
  async pay(token: string, appointmentId: string): Promise<{ url: string }> {
    const patient = await this.findByToken(token);
    const session = await this.prisma.appointment.findFirst({ where: { id: appointmentId, patientId: patient.id, status: { in: OPEN } }, select: sessionSelect });
    if (!session) throw new NotFoundException('Sessão não encontrada');
    if (paymentState(session, patient.billingMode, !!patient.clinic.mpAccessTokenEnc) !== 'DUE') throw new BadRequestException('Esta sessão não tem pagamento em aberto');
    const paymentToken = await this.payments.createForOnlineBooking(patient.clinicId, appointmentId);
    if (!paymentToken) throw new BadRequestException('O pagamento pelo link não está disponível agora. Fale com a clínica.');
    return { url: `${this.config.get('FRONTEND_URL', { infer: true })}/pagar/${paymentToken}` };
  }

  /** Pega um horário da lista de espera. */
  async claim(token: string, offerId: string): Promise<void> {
    const patient = await this.findByToken(token);
    await this.waitlist.claim(patient.id, offerId);
  }

  // ---------- auxiliares ----------

  private url(token: string): string {
    return portalUrl(this.config.get('FRONTEND_URL', { infer: true }), token);
  }

  private canChange(s: { status: AppointmentStatus; startsAt: Date }, now = new Date()): boolean {
    return OPEN.includes(s.status) && s.startsAt.getTime() - now.getTime() >= CHANGE_DEADLINE_HOURS * HOUR;
  }

  private assertCanChange(s: { status: AppointmentStatus; startsAt: Date }): void {
    if (!OPEN.includes(s.status)) throw new BadRequestException('Esta sessão não está mais marcada');
    if (!this.canChange(s)) {
      throw new ForbiddenException(`Pelo link, dá para remarcar ou cancelar até ${CHANGE_DEADLINE_HOURS} horas antes. Agora, fale com a clínica.`);
    }
  }

  private async freeSlots(
    db: Prisma.TransactionClient,
    clinicId: string,
    timeZone: string,
    session: { id: string; professionalId: string; startsAt: Date; endsAt: Date },
    ymd: string,
  ) {
    const availability = await db.availability.findMany({
      where: { userId: session.professionalId },
      select: { weekday: true, startMinute: true, endMinute: true, slotMinutes: true },
    });
    const dayStart = zonedToUtc(ymd, 0, timeZone);
    const dayEnd = zonedToUtc(addDaysYmd(ymd, 1), 0, timeZone);
    // A própria sessão não ocupa o horário (o paciente pode mudar só alguns minutos).
    const busy = (await busyIntervals(db, clinicId, session.professionalId, dayStart, dayEnd)).filter(
      (b) => !(b.start.getTime() === session.startsAt.getTime() && b.end.getTime() === session.endsAt.getTime()),
    );
    return computeSlots({
      ymd,
      timeZone,
      availability,
      busy,
      now: new Date(),
      minLeadMinutes: MIN_LEAD_MINUTES,
      durationMinutes: Math.round((session.endsAt.getTime() - session.startsAt.getTime()) / 60_000),
    }).filter((s) => s.start.getTime() !== session.startsAt.getTime());
  }

  private async ownSession(patientId: string, appointmentId: string) {
    const session = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, patientId },
      select: { id: true, professionalId: true, startsAt: true, endsAt: true, status: true },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada');
    return session;
  }

  private async findByToken(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException('Link não encontrado');
    const patient = await this.prisma.patient.findUnique({
      where: { portalToken: token },
      select: {
        id: true,
        clinicId: true,
        name: true,
        billingMode: true,
        anonymizedAt: true,
        clinic: { select: { name: true, timezone: true, mpAccessTokenEnc: true } },
      },
    });
    if (!patient || patient.anonymizedAt) throw new NotFoundException('Link não encontrado');
    return patient;
  }

  private async ensurePatient(actor: AuthUser, patientId: string): Promise<void> {
    if (![Role.ADMIN, Role.PROFESSIONAL, Role.RECEPTIONIST].includes(actor.role)) throw new ForbiddenException();
    const exists = await this.prisma.patient.count({ where: { id: patientId, clinicId: actor.clinicId, anonymizedAt: null } });
    if (!exists) throw new NotFoundException('Paciente não encontrado');
  }
}

type SessionRow = Prisma.AppointmentGetPayload<{ select: typeof sessionSelect }>;

/** Paga, coberta por pacote, na mensalidade, a pagar pelo link, ou sem cobrança pelo link. */
export function paymentState(s: SessionRow, billingMode: string, acceptsPayments: boolean): PortalPaymentState {
  if (s.financialEntries.length || s.payments.length) return 'PAID';
  if (s.packageId) return 'PACKAGE';
  if (s.paymentItems.length || billingMode === 'MONTHLY') return 'MONTHLY';
  if (s.status !== AppointmentStatus.PENDING && acceptsPayments && s.priceCents && s.priceCents > 0 && billingMode !== 'PACKAGE') return 'DUE';
  return 'NONE';
}
