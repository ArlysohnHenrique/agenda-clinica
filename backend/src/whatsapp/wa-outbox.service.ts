import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppointmentStatus, Prisma, WaKind } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { DemoService } from '../demo/demo.service';
import { addDaysYmd, zonedParts } from '../common/timezone';
import { GoogleService } from '../google/google.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env';
import { InboundMessage, sleep, WaConnectionService } from './wa-connection.service';
import { FORM_DEFS } from '../forms/form-defs';
import { ensurePortalToken, portalUrl } from '../portal/portal-token';
import { findBlock, hasOverlap } from '../common/scheduling';
import { TemplateKey } from './wa-templates';
import { WaTemplatesService } from './wa-templates.service';
import { describeWhen, jidPhone, MessageContext, parseReply, phoneKey, templateValues, toInternationalBR } from './wa-text';

const HOUR = 3_600_000;
const OPEN: AppointmentStatus[] = [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED];
/** Mensagens por rodada de envio (uma rodada por minuto, com intervalo entre cada envio). */
const BATCH = 20;
/** Avisos de agendamento/cancelamento que ficaram presos (WhatsApp desconectado) não saem atrasados. */
const STALE_AFTER: Partial<Record<WaKind, number>> = {
  BOOKED: 12 * HOUR,
  CANCELED: 12 * HOUR,
  RESCHEDULED: 12 * HOUR,
  BIRTHDAY: 14 * HOUR,
  PAYMENT: 2 * HOUR,
  MEETING_LINK: 2 * HOUR,
  REMINDER_MANUAL: 2 * HOUR,
  MONTHLY_CHARGE: 2 * HOUR,
  PACKAGE_CHARGE: 2 * HOUR,
  FORM_LINK: 2 * HOUR,
  BOOKING_PENDING: 12 * HOUR,
  BOOKING_APPROVED: 12 * HOUR,
  BOOKING_DECLINED: 12 * HOUR,
  WAITLIST_OFFER: 3 * HOUR,
  PORTAL_LINK: 2 * HOUR,
  PRO_NEW_BOOKING: 12 * HOUR,
  BOOKING_LINK: 12 * HOUR,
};
/** Mensagens que a equipe manda na hora, por um botão (não dependem das mensagens automáticas ligadas). */
const ON_DEMAND: WaKind[] = [
  WaKind.PAYMENT,
  WaKind.MEETING_LINK,
  WaKind.REMINDER_MANUAL,
  WaKind.MONTHLY_CHARGE,
  WaKind.PACKAGE_CHARGE,
  WaKind.FORM_LINK,
  WaKind.BOOKING_APPROVED,
  WaKind.BOOKING_DECLINED,
  WaKind.PORTAL_LINK,
];
/** Pedidas por botão e que ainda fazem sentido com a sessão em andamento (até o horário de término). */
const DURING_SESSION: WaKind[] = [WaKind.MEETING_LINK, WaKind.REMINDER_MANUAL];
/**
 * Mensagens que respondem a algo que o paciente ou a equipe fez (pedido de horário, lista de espera, botões):
 * não dependem das mensagens automáticas ligadas na clínica, só do plano e da autorização do paciente.
 */
const TRANSACTIONAL = [...ON_DEMAND, WaKind.BOOKING_PENDING, WaKind.WAITLIST_OFFER, WaKind.PRO_NEW_BOOKING, WaKind.BOOKING_LINK] as const;
type TransactionalKind =
  | 'PAYMENT'
  | 'MEETING_LINK'
  | 'REMINDER_MANUAL'
  | 'MONTHLY_CHARGE'
  | 'PACKAGE_CHARGE'
  | 'FORM_LINK'
  | 'BOOKING_APPROVED'
  | 'BOOKING_DECLINED'
  | 'PORTAL_LINK'
  | 'BOOKING_PENDING'
  | 'WAITLIST_OFFER'
  | 'PRO_NEW_BOOKING'
  | 'BOOKING_LINK';
const isTransactional = (kind: WaKind): kind is TransactionalKind => (TRANSACTIONAL as readonly WaKind[]).includes(kind);
/** Mensagens que levam o link pessoal do paciente. */
const PORTAL_KINDS: WaKind[] = [WaKind.BOOKING_APPROVED, WaKind.WAITLIST_OFFER, WaKind.PORTAL_LINK];
/** Cobranças: o link e os valores vêm da cobrança (Payment) na hora do envio. */
const CHARGE_KINDS: WaKind[] = [WaKind.PAYMENT, WaKind.MONTHLY_CHARGE, WaKind.PACKAGE_CHARGE];
const REMINDER_KINDS: WaKind[] = [WaKind.REMINDER_24H, WaKind.REMINDER_2H, WaKind.REMINDER_MANUAL];
/** Mensagem pedida por um botão é enviada na hora pela própria requisição; a rodada de envio só pega as que ficaram para trás. */
const PAYMENT_GRACE_MS = 2 * 60_000;
/** O aviso ao profissional espera uns minutos: quem escolheu pagar agora já costuma ter pago. */
const PRO_NOTICE_DELAY_MS = 3 * 60_000;

/** Página de autoagendamento; com profissional, ele já vem escolhido. */
export function bookingLinkUrl(frontend: string, slug: string, professionalId: string | null): string {
  const url = `${frontend}/agendar/${encodeURIComponent(slug)}`;
  return professionalId ? `${url}?profissional=${professionalId}` : url;
}

export interface SendNowResult {
  sent: boolean;
  /** Por que não foi pelo WhatsApp do sistema (a equipe envia pelo próprio WhatsApp). */
  reason?: string;
}
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** Aniversário: a mensagem sai a partir das 9h no fuso da clínica. */
const BIRTHDAY_HOUR = 9;

export type WaPrefKey = 'booked' | 'reminder24h' | 'reminder2h' | 'canceled' | 'birthday';
export type WaPrefs = Partial<Record<WaPrefKey, boolean>>;

const PREF_OF: Record<Exclude<WaKind, TransactionalKind>, WaPrefKey> = {
  BOOKED: 'booked',
  REMINDER_24H: 'reminder24h',
  REMINDER_2H: 'reminder2h',
  CANCELED: 'canceled',
  RESCHEDULED: 'canceled',
  BIRTHDAY: 'birthday',
};
const CLINIC_FLAG = { booked: 'waBooked', reminder24h: 'waReminder24h', reminder2h: 'waReminder2h', canceled: 'waCanceled', birthday: 'waBirthday' } as const;

/** A escolha do paciente (true/false) vale mais que a da clínica. */
const wants = (waPrefs: Prisma.JsonValue, key: WaPrefKey, clinicDefault: boolean) => (waPrefs as WaPrefs | null)?.[key] ?? clinicDefault;

/** Clínica com lembretes ligados e plano pago válido (plano vencido vale como Gratuito). */
const clinicCanSend = (now: Date): Prisma.ClinicWhereInput => ({
  remindersEnabled: true,
  plan: { not: 'FREE' },
  OR: [{ planExpiresAt: null }, { planExpiresAt: { gt: now } }],
});
/** Plano pago válido (para as mensagens que não dependem dos lembretes ligados). */
const clinicPlanValid = (now: Date): Prisma.ClinicWhereInput => ({ plan: { not: 'FREE' }, OR: [{ planExpiresAt: null }, { planExpiresAt: { gt: now } }] });
/** Motivo mostrado quando a conta de demonstração tenta enviar algo. */
export const DEMO_SKIP = 'A conta de demonstração não envia mensagens pelo WhatsApp';

const patientCanReceive: Prisma.PatientWhereInput = { whatsappOptIn: true, phone: { not: null }, anonymizedAt: null, archivedAt: null };

const messageInclude = {
  patient: { select: { name: true, phone: true, whatsappOptIn: true, anonymizedAt: true, archivedAt: true, waPrefs: true } },
  clinic: {
    select: {
      name: true,
      timezone: true,
      slug: true,
      onlineBookingEnabled: true,
      remindersEnabled: true,
      plan: true,
      planExpiresAt: true,
      waBooked: true,
      waReminder24h: true,
      waReminder2h: true,
      waCanceled: true,
      waBirthday: true,
    },
  },
  appointment: {
    select: {
      startsAt: true,
      endsAt: true,
      status: true,
      videoCall: true,
      meetingUrl: true,
      seriesId: true,
      patientReply: true,
      professional: { select: { name: true, docName: true, whatsappPhone: true } },
    },
  },
} satisfies Prisma.WhatsAppMessageInclude;
type QueuedMessage = Prisma.WhatsAppMessageGetPayload<{ include: typeof messageInclude }>;

/**
 * Mensagens automáticas do WhatsApp (conexão própria): fila no banco, enviada aos poucos.
 * Os pontos do sistema só "anotam" o que precisa sair (agendou, cancelou, remarcou); o texto é montado
 * na hora do envio, com os dados daquele momento, e tudo é conferido de novo (paciente autorizou? a clínica
 * ainda quer esse tipo de mensagem? a sessão continua marcada?).
 */
@Injectable()
export class WaOutboxService implements OnModuleInit {
  private readonly logger = new Logger('WhatsAppFila');
  private draining = false;
  /** Último aviso de "conversa automática" por número (no máximo um por dia). */
  private readonly noticeSentAt = new Map<string, number>();
  /** Espera entre um envio e outro; os testes trocam por zero. */
  pause = () => sleep(6_000 + Math.random() * 9_000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly connection: WaConnectionService,
    private readonly google: GoogleService,
    private readonly audit: AuditService,
    private readonly templates: WaTemplatesService,
    private readonly config: ConfigService<Env, true>,
    private readonly demo: DemoService,
  ) {}

  onModuleInit(): void {
    this.connection.setInboundHandler((message) => this.handleInbound(message));
  }

  get active(): boolean {
    return this.settings.get('WHATSAPP_PROVIDER', { infer: true }) === 'baileys';
  }

  // ---------- Avisos dos pontos do sistema (nunca atrapalham a ação que os chamou) ----------

  /** Atendimento(s) marcado(s): um aviso só, mesmo numa repetição. */
  async onBooked(appointmentId: string): Promise<void> {
    await this.enqueueFor([appointmentId], (a) => ({ kind: WaKind.BOOKED, dedupeKey: `BOOKED:${a.id}` }));
  }

  /** Cancelado pela clínica. wholeSeries: "esta e as próximas" (um aviso só). */
  async onCanceled(appointmentId: string, wholeSeries = false): Promise<void> {
    await this.enqueueFor([appointmentId], (a) => ({
      kind: WaKind.CANCELED,
      dedupeKey: `${wholeSeries ? 'CANCELED_SERIES' : 'CANCELED'}:${a.id}`,
    }));
  }

  /** Horário mudou: avisa o novo horário (e os lembretes recomeçam, porque a chave deles inclui o horário). */
  async onRescheduled(appointmentId: string): Promise<void> {
    await this.enqueueFor([appointmentId], (a) => ({ kind: WaKind.RESCHEDULED, dedupeKey: `RESCHEDULED:${a.id}:${a.startsAt.getTime()}` }));
  }

  /** Pedido feito pelo site com profissional que aprova antes: avisa que o horário ficou reservado. */
  async onBookingRequested(appointmentId: string): Promise<void> {
    await this.enqueueFor([appointmentId], (a) => ({ kind: WaKind.BOOKING_PENDING, dedupeKey: `BOOKING_PENDING:${a.id}` }), false);
  }

  /**
   * Avisa o profissional (WhatsApp dos avisos, em Configurações) que o paciente marcou ou pediu um horário pelo site.
   * Vai para o profissional, não para o paciente: não depende da autorização do paciente.
   */
  async notifyProfessional(appointmentId: string): Promise<void> {
    if (!this.active) return;
    try {
      const now = new Date();
      const a = await this.prisma.appointment.findFirst({
        where: { id: appointmentId, clinic: clinicPlanValid(now), professional: { whatsappPhone: { not: null } } },
        select: { id: true, clinicId: true, patientId: true },
      });
      if (!a) return;
      await this.prisma.whatsAppMessage.createMany({
        data: [{ clinicId: a.clinicId, patientId: a.patientId, appointmentId: a.id, kind: WaKind.PRO_NEW_BOOKING, dedupeKey: `PRO_NEW_BOOKING:${a.id}` }],
        skipDuplicates: true,
      });
    } catch (error) {
      this.logger.warn(`Falha ao anotar aviso ao profissional: ${(error as Error).message}`);
    }
  }

  /** Link do autoagendamento para os pacientes escolhidos pela equipe (sai aos poucos pela fila). */
  async queueBookingLinks(clinicId: string, patientIds: string[], professionalId: string | null): Promise<number> {
    if (!patientIds.length) return 0;
    const at = Date.now();
    const { count } = await this.prisma.whatsAppMessage.createMany({
      data: patientIds.map((patientId) => ({
        clinicId,
        patientId,
        kind: WaKind.BOOKING_LINK,
        dedupeKey: `BOOKING_LINK:${patientId}:${professionalId ?? 'all'}:${at}`,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  /** Pedido não aprovado a tempo (cancelado pelo sistema): avisa o paciente pela fila. */
  async onBookingExpired(appointmentId: string): Promise<void> {
    await this.enqueueFor([appointmentId], (a) => ({ kind: WaKind.BOOKING_DECLINED, dedupeKey: `BOOKING_DECLINED:${a.id}` }), false);
  }

  /** O profissional aprovou ou recusou o pedido: avisa na hora e devolve se saiu. */
  sendBookingDecision(appointmentId: string, approved: boolean): Promise<SendNowResult> {
    return this.sendNow(approved ? WaKind.BOOKING_APPROVED : WaKind.BOOKING_DECLINED, appointmentId);
  }

  /** Horário livre: avisa os pacientes da lista de espera (quem marcar primeiro leva). */
  async offerToWaitlist(appointmentId: string, patientIds: string[]): Promise<number> {
    if (!this.active || !patientIds.length) return 0;
    try {
      const now = new Date();
      const appointment = await this.prisma.appointment.findFirst({ where: { id: appointmentId, clinic: clinicPlanValid(now) }, select: { clinicId: true } });
      if (!appointment) return 0;
      const patients = await this.prisma.patient.findMany({ where: { id: { in: patientIds }, ...patientCanReceive }, select: { id: true } });
      if (!patients.length) return 0;
      const { count } = await this.prisma.whatsAppMessage.createMany({
        data: patients.map((p) => ({
          clinicId: appointment.clinicId,
          patientId: p.id,
          appointmentId,
          kind: WaKind.WAITLIST_OFFER,
          dedupeKey: `WAITLIST_OFFER:${appointmentId}:${p.id}`,
        })),
        skipDuplicates: true,
      });
      return count;
    } catch (error) {
      this.logger.warn(`Falha ao avisar a lista de espera: ${(error as Error).message}`);
      return 0;
    }
  }

  /** Link pessoal do paciente: manda na hora (botão na ficha). */
  async sendPortalLink(patientId: string): Promise<SendNowResult> {
    if (!this.active) return { sent: false, reason: 'O WhatsApp do sistema não está ligado' };
    if (!this.connection.isOpen) return { sent: false, reason: 'O WhatsApp do sistema está desconectado' };
    try {
      const now = new Date();
      const patient = await this.prisma.patient.findUnique({
        where: { id: patientId },
        select: { clinicId: true, whatsappOptIn: true, phone: true, anonymizedAt: true, archivedAt: true, clinic: { select: { plan: true, planExpiresAt: true } } },
      });
      if (!patient) return { sent: false, reason: 'Paciente não encontrado' };
      const blocked = this.cannotSend(patient.clinic, patient, now);
      if (blocked) return { sent: false, reason: blocked };
      const created = await this.prisma.whatsAppMessage.create({
        data: { clinicId: patient.clinicId, patientId, kind: WaKind.PORTAL_LINK, dedupeKey: `PORTAL_LINK:${patientId}:${now.getTime()}` },
        include: messageInclude,
      });
      return await this.sendAndReport(created);
    } catch (error) {
      this.logger.warn(`Falha ao enviar o link do paciente: ${(error as Error).message}`);
      return { sent: false, reason: 'Não foi possível enviar pelo WhatsApp do sistema' };
    }
  }

  /** Cobrança: manda o link de pagamento na hora (a equipe clicou em "enviar cobrança"). */
  onPaymentLink(appointmentId: string, paymentId: string): Promise<SendNowResult> {
    return this.sendNow(WaKind.PAYMENT, appointmentId, paymentId);
  }

  /**
   * Cobrança da mensalidade ou do pacote: manda o link na hora (pela equipe ou pela rotina do dia da cobrança).
   * Não depende das mensagens automáticas ligadas na clínica, mas o paciente precisa ter autorizado.
   */
  async sendCharge(paymentId: string): Promise<SendNowResult> {
    if (!this.active) return { sent: false, reason: 'O WhatsApp do sistema não está ligado' };
    if (!this.connection.isOpen) return { sent: false, reason: 'O WhatsApp do sistema está desconectado' };
    try {
      const now = new Date();
      const payment = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: {
          kind: true,
          clinicId: true,
          patientId: true,
          clinic: { select: { plan: true, planExpiresAt: true } },
          patient: { select: { whatsappOptIn: true, phone: true, anonymizedAt: true, archivedAt: true } },
        },
      });
      if (!payment?.patientId || !payment.patient || payment.kind === 'SESSION') return { sent: false, reason: 'Cobrança não encontrada' };
      const blocked = this.cannotSend(payment.clinic, payment.patient, now);
      if (blocked) return { sent: false, reason: blocked };
      const kind = payment.kind === 'MONTHLY' ? WaKind.MONTHLY_CHARGE : WaKind.PACKAGE_CHARGE;
      const created = await this.prisma.whatsAppMessage.create({
        data: { clinicId: payment.clinicId, patientId: payment.patientId, paymentId, kind, dedupeKey: `${kind}:${paymentId}:${now.getTime()}` },
        include: messageInclude,
      });
      return await this.sendAndReport(created);
    } catch (error) {
      this.logger.warn(`Falha ao enviar cobrança: ${(error as Error).message}`);
      return { sent: false, reason: 'Não foi possível enviar pelo WhatsApp do sistema' };
    }
  }

  /** Formulário (anamnese, PHQ-9, GAD-7): manda o link na hora. Não depende das mensagens automáticas ligadas. */
  async sendForm(formRequestId: string): Promise<SendNowResult> {
    if (!this.active) return { sent: false, reason: 'O WhatsApp do sistema não está ligado' };
    if (!this.connection.isOpen) return { sent: false, reason: 'O WhatsApp do sistema está desconectado' };
    try {
      const now = new Date();
      const form = await this.prisma.formRequest.findUnique({
        where: { id: formRequestId },
        select: {
          clinicId: true,
          patientId: true,
          clinic: { select: { plan: true, planExpiresAt: true } },
          patient: { select: { whatsappOptIn: true, phone: true, anonymizedAt: true, archivedAt: true } },
        },
      });
      if (!form) return { sent: false, reason: 'Formulário não encontrado' };
      const blocked = this.cannotSend(form.clinic, form.patient, now);
      if (blocked) return { sent: false, reason: blocked };
      const created = await this.prisma.whatsAppMessage.create({
        data: {
          clinicId: form.clinicId,
          patientId: form.patientId,
          formRequestId,
          kind: WaKind.FORM_LINK,
          dedupeKey: `FORM_LINK:${formRequestId}:${now.getTime()}`,
        },
        include: messageInclude,
      });
      return await this.sendAndReport(created);
    } catch (error) {
      this.logger.warn(`Falha ao enviar formulário: ${(error as Error).message}`);
      return { sent: false, reason: 'Não foi possível enviar pelo WhatsApp do sistema' };
    }
  }

  /** Plano e paciente permitem mandar pelo WhatsApp do sistema? Devolve o motivo quando não. */
  private cannotSend(
    clinic: { plan: string; planExpiresAt: Date | null },
    patient: { whatsappOptIn: boolean; phone: string | null; anonymizedAt: Date | null; archivedAt: Date | null },
    now: Date,
  ): string | null {
    if (clinic.plan === 'FREE' || (clinic.planExpiresAt && clinic.planExpiresAt <= now)) {
      return 'O plano da clínica não inclui mensagens pelo WhatsApp do sistema';
    }
    if (!patient.phone || patient.anonymizedAt || patient.archivedAt) return 'Paciente sem telefone';
    if (!patient.whatsappOptIn) return 'O paciente não autorizou receber mensagens pelo WhatsApp';
    return null;
  }

  private async sendAndReport(created: QueuedMessage): Promise<SendNowResult> {
    await this.sendOne(created);
    const after = await this.prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: created.id }, select: { status: true, error: true } });
    return after.status === 'SENT' ? { sent: true } : { sent: false, reason: after.error ?? 'Não foi possível enviar' };
  }

  /** Sessão online: manda o link da sala do Meet na hora. */
  sendMeetingLink(appointmentId: string): Promise<SendNowResult> {
    return this.sendNow(WaKind.MEETING_LINK, appointmentId);
  }

  /** Lembrete pedido pela equipe (com as opções 1/2/3 se o paciente ainda não confirmou). */
  sendReminderNow(appointmentId: string): Promise<SendNowResult> {
    return this.sendNow(WaKind.REMINDER_MANUAL, appointmentId);
  }

  /**
   * Envia na hora uma mensagem pedida por um botão e devolve se saiu. Quando não dá (WhatsApp do sistema
   * desligado, paciente sem autorização...), devolve o motivo para a tela mostrar.
   */
  private async sendNow(kind: WaKind, appointmentId: string, paymentId?: string): Promise<SendNowResult> {
    if (!this.active) return { sent: false, reason: 'O WhatsApp do sistema não está ligado' };
    if (!this.connection.isOpen) return { sent: false, reason: 'O WhatsApp do sistema está desconectado' };
    try {
      const now = new Date();
      const appointment = await this.prisma.appointment.findUnique({
        where: { id: appointmentId },
        select: {
          clinicId: true,
          patientId: true,
          status: true,
          startsAt: true,
          endsAt: true,
          videoCall: true,
          meetingUrl: true,
          clinic: { select: { plan: true, planExpiresAt: true } },
          patient: { select: { whatsappOptIn: true, phone: true, anonymizedAt: true, archivedAt: true } },
        },
      });
      if (!appointment) return { sent: false, reason: 'Atendimento não encontrado' };
      const blocked = this.cannotSend(appointment.clinic, appointment.patient, now);
      if (blocked) return { sent: false, reason: blocked };
      if (kind === WaKind.BOOKING_DECLINED) {
        if (appointment.status !== AppointmentStatus.CANCELED) return { sent: false, reason: 'O pedido não foi recusado' };
        if (appointment.startsAt <= now) return { sent: false, reason: 'O horário do atendimento já passou' };
      } else if (kind !== WaKind.PAYMENT) {
        if (!OPEN.includes(appointment.status)) return { sent: false, reason: 'O atendimento não está marcado' };
        // Lembrete e link do Meet pelo botão valem até o fim da sessão (ex.: paciente atrasado pedindo o link).
        const limit = DURING_SESSION.includes(kind) ? appointment.endsAt : appointment.startsAt;
        if (limit <= now) return { sent: false, reason: DURING_SESSION.includes(kind) ? 'O atendimento já terminou' : 'O horário do atendimento já passou' };
      }
      if (kind === WaKind.MEETING_LINK && (!appointment.videoCall || !appointment.meetingUrl)) {
        return { sent: false, reason: 'Crie a sala do Meet antes de enviar o link' };
      }

      const created = await this.prisma.whatsAppMessage.create({
        data: {
          clinicId: appointment.clinicId,
          patientId: appointment.patientId,
          appointmentId,
          paymentId,
          kind,
          dedupeKey: `${kind}:${paymentId ?? appointmentId}:${now.getTime()}`,
        },
        include: messageInclude,
      });
      return await this.sendAndReport(created);
    } catch (error) {
      this.logger.warn(`Falha ao enviar ${kind}: ${(error as Error).message}`);
      return { sent: false, reason: 'Não foi possível enviar pelo WhatsApp do sistema' };
    }
  }

  private async enqueueFor(
    ids: string[],
    build: (a: { id: string; startsAt: Date }) => { kind: WaKind; dedupeKey: string },
    needsReminders = true,
  ): Promise<void> {
    if (!this.active) return;
    try {
      const now = new Date();
      const appointments = await this.prisma.appointment.findMany({
        where: { id: { in: ids }, clinic: needsReminders ? clinicCanSend(now) : clinicPlanValid(now), patient: patientCanReceive },
        select: { id: true, clinicId: true, patientId: true, startsAt: true },
      });
      const rows = appointments
        .filter((a) => a.startsAt > now)
        .map((a) => ({ clinicId: a.clinicId, patientId: a.patientId, appointmentId: a.id, ...build(a) }));
      if (rows.length) await this.prisma.whatsAppMessage.createMany({ data: rows, skipDuplicates: true });
    } catch (error) {
      this.logger.warn(`Falha ao anotar mensagem: ${(error as Error).message}`);
    }
  }

  // ---------- Agendador: lembretes e aniversários ----------

  /** Lembretes de 24h e 2h antes. A chave inclui o horário: remarcou, o lembrete do novo horário sai também. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async scheduleReminders(now = new Date()): Promise<void> {
    if (!this.active) return;
    try {
      const appointments = await this.prisma.appointment.findMany({
        where: {
          status: { in: OPEN },
          startsAt: { gt: new Date(now.getTime() + 15 * 60_000), lte: new Date(now.getTime() + 24 * HOUR) },
          clinic: clinicCanSend(now),
          patient: patientCanReceive,
        },
        select: {
          id: true,
          clinicId: true,
          patientId: true,
          startsAt: true,
          createdAt: true,
          rescheduledAt: true,
          clinic: { select: { waReminder24h: true, waReminder2h: true } },
          patient: { select: { waPrefs: true } },
        },
        take: 500,
      });

      const rows: Prisma.WhatsAppMessageCreateManyInput[] = [];
      for (const a of appointments) {
        const untilStart = a.startsAt.getTime() - now.getTime();
        const lastChange = Math.max(a.createdAt.getTime(), a.rescheduledAt?.getTime() ?? 0);
        const base = { clinicId: a.clinicId, patientId: a.patientId, appointmentId: a.id };
        if (untilStart <= 2 * HOUR) {
          // Marcado há menos de 1 hora: o aviso de agendamento já basta.
          if (wants(a.patient.waPrefs, 'reminder2h', a.clinic.waReminder2h) && now.getTime() - lastChange > HOUR) {
            rows.push({ ...base, kind: WaKind.REMINDER_2H, dedupeKey: `REMINDER_2H:${a.id}:${a.startsAt.getTime()}` });
          }
        } else if (wants(a.patient.waPrefs, 'reminder24h', a.clinic.waReminder24h) && now.getTime() - lastChange > 4 * HOUR) {
          rows.push({ ...base, kind: WaKind.REMINDER_24H, dedupeKey: `REMINDER_24H:${a.id}:${a.startsAt.getTime()}` });
        }
      }
      if (rows.length) await this.prisma.whatsAppMessage.createMany({ data: rows, skipDuplicates: true });
    } catch (error) {
      this.logger.warn(`Falha ao agendar lembretes: ${(error as Error).message}`);
    }
  }

  @Cron('5 * * * *')
  async scheduleBirthdays(now = new Date()): Promise<void> {
    if (!this.active) return;
    try {
      const clinics = await this.prisma.clinic.findMany({ where: clinicCanSend(now), select: { id: true, timezone: true, waBirthday: true } });
      for (const clinic of clinics) {
        const local = zonedParts(now, clinic.timezone);
        if (local.minuteOfDay < BIRTHDAY_HOUR * 60) continue;
        const [year, month, day] = local.ymd.split('-').map(Number);
        // Quem nasceu em 29/02 recebe em 28/02 nos anos que não são bissextos.
        const isFeb28NonLeap = month === 2 && day === 28 && addDaysYmd(local.ymd, 1).endsWith('-03-01');
        const patients = await this.prisma.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Patient"
          WHERE "clinicId" = ${clinic.id}::uuid AND "birthDate" IS NOT NULL AND "whatsappOptIn" = true
            AND phone IS NOT NULL AND "anonymizedAt" IS NULL AND "archivedAt" IS NULL
            AND EXTRACT(MONTH FROM "birthDate") = ${month}
            AND (EXTRACT(DAY FROM "birthDate") = ${day} OR (${isFeb28NonLeap} AND EXTRACT(DAY FROM "birthDate") = 29))
            -- A escolha do paciente vale mais que a da clínica.
            AND COALESCE(("waPrefs"->>'birthday')::boolean, ${clinic.waBirthday})`;
        if (!patients.length) continue;
        await this.prisma.whatsAppMessage.createMany({
          data: patients.map((p) => ({ clinicId: clinic.id, patientId: p.id, kind: WaKind.BIRTHDAY, dedupeKey: `BIRTHDAY:${p.id}:${year}` })),
          skipDuplicates: true,
        });
      }
    } catch (error) {
      this.logger.warn(`Falha ao agendar aniversários: ${(error as Error).message}`);
    }
  }

  /** Histórico de mensagens: guardado por 90 dias. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOld(): Promise<void> {
    await this.prisma.whatsAppMessage.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 90 * 24 * HOUR) } } }).catch(() => undefined);
  }

  // ---------- Envio ----------

  @Cron(CronExpression.EVERY_MINUTE)
  async drain(): Promise<number> {
    if (!this.active || !this.connection.isOpen || this.draining) return 0;
    this.draining = true;
    let sent = 0;
    try {
      const queued = await this.prisma.whatsAppMessage.findMany({
        where: {
          status: 'PENDING',
          NOT: [
            { kind: { in: ON_DEMAND }, createdAt: { gt: new Date(Date.now() - PAYMENT_GRACE_MS) } },
            { kind: WaKind.PRO_NEW_BOOKING, createdAt: { gt: new Date(Date.now() - PRO_NOTICE_DELAY_MS) } },
          ],
        },
        include: messageInclude,
        orderBy: { createdAt: 'asc' },
        take: BATCH,
      });
      for (const message of queued) {
        if (!this.connection.isOpen) break;
        if (await this.sendOne(message)) {
          sent++;
          await this.pause();
        }
      }
    } catch (error) {
      this.logger.warn(`Falha na rodada de envio: ${(error as Error).message}`);
    } finally {
      this.draining = false;
    }
    return sent;
  }

  /** Envia uma mensagem da fila. Devolve true se algo foi enviado. */
  private async sendOne(message: QueuedMessage): Promise<boolean> {
    const now = new Date();
    // A conta de demonstração é pública (senha divulgada): nada sai pelo WhatsApp do sistema a partir dela,
    // senão qualquer visitante poderia mandar mensagens a números de terceiros e o número seria banido.
    const skip = (await this.demo.isDemoClinic(message.clinicId)) ? DEMO_SKIP : this.skipReason(message, now);
    if (skip) {
      await this.prisma.whatsAppMessage.update({ where: { id: message.id }, data: { status: 'SKIPPED', error: skip } });
      return false;
    }

    let ctx = await this.withSeriesCount(message, this.context(message, now));
    if (CHARGE_KINDS.includes(message.kind)) {
      const payment = message.paymentId
        ? await this.prisma.payment.findUnique({
            where: { id: message.paymentId },
            include: {
              professional: { select: { name: true, docName: true, whatsappPhone: true } },
              package: { select: { sessions: true } },
              items: { select: { appointment: { select: { startsAt: true } } } },
            },
          })
        : null;
      const reason = !payment
        ? 'Cobrança não existe mais'
        : payment.status === 'PAID'
          ? 'Cobrança já paga'
          : payment.status === 'CANCELED' || payment.expiresAt <= now
            ? 'Cobrança cancelada ou vencida'
            : null;
      if (reason || !payment) {
        await this.prisma.whatsAppMessage.update({ where: { id: message.id }, data: { status: 'SKIPPED', error: reason } });
        return false;
      }
      ctx = {
        ...ctx,
        paymentUrl: `${this.config.get('FRONTEND_URL', { infer: true })}/pagar/${payment.token}`,
        pixCents: payment.pixCents,
        cardCents: payment.cardCents,
      };
      if (payment.professional) {
        ctx.professionalName = payment.professional.docName ?? payment.professional.name;
        ctx.contactPhone ??= payment.professional.whatsappPhone;
      }
      if (payment.kind === 'MONTHLY' && payment.period) {
        ctx.month = MONTHS[Number(payment.period.slice(5, 7)) - 1];
        ctx.sessionDates = payment.items
          .map((i) => i.appointment.startsAt)
          .sort((a, b) => a.getTime() - b.getTime())
          .map((d) => describeWhen(d, message.clinic.timezone, now).date);
      }
      if (payment.package) ctx.packageSessions = payment.package.sessions;
    }
    if (message.kind === 'FORM_LINK') {
      const form = message.formRequestId
        ? await this.prisma.formRequest.findUnique({
            where: { id: message.formRequestId },
            include: { professional: { select: { name: true, docName: true, whatsappPhone: true } } },
          })
        : null;
      if (!form || form.status !== 'PENDING' || form.expiresAt <= now) {
        await this.prisma.whatsAppMessage.update({ where: { id: message.id }, data: { status: 'SKIPPED', error: 'Formulário respondido, cancelado ou vencido' } });
        return false;
      }
      ctx = {
        ...ctx,
        professionalName: form.professional.docName ?? form.professional.name,
        contactPhone: form.professional.whatsappPhone,
        formTitle: FORM_DEFS[form.kind].title,
        formUrl: `${this.config.get('FRONTEND_URL', { infer: true })}/formulario/${form.token}`,
      };
    }
    if (message.kind === 'WAITLIST_OFFER') {
      const offer = message.appointmentId ? await this.prisma.waitlistOffer.findUnique({ where: { appointmentId: message.appointmentId } }) : null;
      const taken =
        !offer ||
        offer.claimedAt ||
        (await hasOverlap(this.prisma, offer.professionalId, offer.startsAt, offer.endsAt)) ||
        (await findBlock(this.prisma, offer.clinicId, offer.professionalId, offer.startsAt, offer.endsAt));
      if (taken) {
        await this.prisma.whatsAppMessage.update({ where: { id: message.id }, data: { status: 'SKIPPED', error: 'O horário já foi ocupado' } });
        return false;
      }
    }
    if (PORTAL_KINDS.includes(message.kind)) {
      ctx.portalUrl = portalUrl(this.config.get('FRONTEND_URL', { infer: true }), await ensurePortalToken(this.prisma, message.patientId));
    }
    if (message.kind === 'BOOKING_LINK') {
      // Chave: BOOKING_LINK:<paciente>:<profissional ou all>:<momento>
      const who = message.dedupeKey.split(':')[2];
      const pro =
        who && who !== 'all' ? await this.prisma.user.findFirst({ where: { id: who, clinicId: message.clinicId }, select: { name: true, docName: true, whatsappPhone: true } }) : null;
      ctx = {
        ...ctx,
        bookingUrl: bookingLinkUrl(this.config.get('FRONTEND_URL', { infer: true }), message.clinic.slug ?? '', pro ? who : null),
        professionalName: pro ? (pro.docName ?? pro.name) : undefined,
        contactPhone: pro?.whatsappPhone ?? ctx.contactPhone,
      };
    }
    const toProfessional = message.kind === 'PRO_NEW_BOOKING';
    if (toProfessional) ctx = { ...ctx, patientPhone: message.patient.phone, situation: await this.bookingSituation(message) };
    const text = this.templates.render(this.templateKey(message), templateValues(ctx, message.kind === 'REMINDER_2H' ? 'short' : 'full'));
    const to = toInternationalBR((toProfessional ? message.appointment?.professional.whatsappPhone : message.patient.phone) ?? '');
    try {
      if (!to) throw new Error('Telefone inválido para WhatsApp');
      const jid = await this.connection.resolveJid(to);
      if (!jid) throw new Error('Este número não tem WhatsApp');
      await this.connection.sendText(jid, text);
      await this.prisma.whatsAppMessage.update({
        where: { id: message.id },
        // O aviso ao profissional não guarda o endereço: a conversa com ele não é tratada como resposta de paciente.
        data: { status: 'SENT', jid: toProfessional ? null : jid, sentAt: new Date(), asksReply: !!ctx.askConfirmation, error: null },
      });
      if (message.appointmentId && REMINDER_KINDS.includes(message.kind)) {
        await this.prisma.appointment.update({ where: { id: message.appointmentId }, data: { reminderSentAt: new Date(), reminderError: null } });
      }
      return true;
    } catch (error) {
      const reason = (error as Error).message.slice(0, 255);
      await this.prisma.whatsAppMessage.update({ where: { id: message.id }, data: { status: 'FAILED', error: reason } });
      if (message.appointmentId && REMINDER_KINDS.includes(message.kind)) {
        await this.prisma.appointment.update({ where: { id: message.appointmentId }, data: { reminderError: reason } }).catch(() => undefined);
      }
      return false;
    }
  }

  /** Motivo para não enviar (conferido na hora do envio), ou null. */
  private skipReason(m: QueuedMessage, now: Date): string | null {
    const stale = STALE_AFTER[m.kind];
    if (stale && now.getTime() - m.createdAt.getTime() > stale) return 'Expirou (WhatsApp estava desconectado)';
    const { clinic, patient, appointment } = m;
    if (clinic.plan === 'FREE' || (clinic.planExpiresAt && clinic.planExpiresAt <= now)) return 'Plano sem lembretes';
    if (m.kind === 'PRO_NEW_BOOKING') {
      if (!appointment) return 'Atendimento não existe mais';
      if (!appointment.professional.whatsappPhone) return 'Profissional sem WhatsApp cadastrado';
      if (appointment.status === AppointmentStatus.CANCELED) return 'Atendimento cancelado';
      return appointment.startsAt <= now ? 'Horário já passou' : null;
    }
    if (isTransactional(m.kind)) {
      // Resposta a algo que o paciente ou a equipe fez: não depende das mensagens automáticas ligadas.
      if (!patient.whatsappOptIn || patient.anonymizedAt || patient.archivedAt || !patient.phone) return 'Paciente sem autorização ou telefone';
      if (m.kind === 'BOOKING_LINK') return clinic.onlineBookingEnabled && clinic.slug ? null : 'Agendamento online desligado';
      if (m.kind === 'MONTHLY_CHARGE' || m.kind === 'PACKAGE_CHARGE' || m.kind === 'FORM_LINK' || m.kind === 'PORTAL_LINK') return null;
      if (!appointment) return 'Atendimento não existe mais';
      if (m.kind === 'PAYMENT') return appointment.status === AppointmentStatus.CANCELED ? 'Atendimento cancelado' : null;
      if (m.kind === 'BOOKING_DECLINED' || m.kind === 'WAITLIST_OFFER') {
        // A sessão cancelada é a referência do horário (recusado ou que ficou livre).
        if (appointment.status !== AppointmentStatus.CANCELED) return 'A sessão não está mais cancelada';
        return appointment.startsAt.getTime() - now.getTime() <= HOUR ? 'Horário já passou' : null;
      }
      if (m.kind === 'BOOKING_PENDING') {
        if (appointment.status !== AppointmentStatus.PENDING) return 'O pedido já foi respondido';
        return appointment.startsAt <= now ? 'Horário já passou' : null;
      }
      if (!OPEN.includes(appointment.status)) return 'Atendimento não está mais marcado';
      if (DURING_SESSION.includes(m.kind) ? appointment.endsAt <= now : appointment.startsAt <= now) return 'Horário já passou';
      if (m.kind === 'MEETING_LINK' && (!appointment.videoCall || !appointment.meetingUrl)) return 'Sessão sem sala do Meet';
      return null;
    }
    if (!clinic.remindersEnabled) return 'Lembretes desligados na clínica';
    const pref = PREF_OF[m.kind];
    const own = (patient.waPrefs as WaPrefs | null)?.[pref];
    if (own === false) return 'Desligado para este paciente';
    if (own === undefined && !clinic[CLINIC_FLAG[pref]]) return 'Tipo de mensagem desligado na clínica';
    if (!patient.whatsappOptIn || patient.anonymizedAt || patient.archivedAt || !patient.phone) return 'Paciente sem autorização ou telefone';

    if (m.kind === 'BIRTHDAY') return null;
    if (!appointment) return 'Atendimento não existe mais';
    if (m.kind === 'CANCELED') {
      if (appointment.status !== AppointmentStatus.CANCELED) return 'Atendimento não está mais cancelado';
      if (appointment.patientReply === 'CANCELED') return 'O próprio paciente cancelou';
      return null;
    }
    if (!OPEN.includes(appointment.status)) return 'Atendimento não está mais marcado';
    const untilStart = appointment.startsAt.getTime() - now.getTime();
    if (untilStart <= 5 * 60_000) return 'Horário já passou';
    if (m.kind === 'REMINDER_24H' && untilStart <= HOUR) return 'Muito perto do horário';
    // Lembrete de um horário antigo (a sessão foi remarcada depois).
    if ((m.kind === 'REMINDER_24H' || m.kind === 'REMINDER_2H' || m.kind === 'RESCHEDULED') && !m.dedupeKey.endsWith(`:${appointment.startsAt.getTime()}`)) {
      return 'Sessão remarcada';
    }
    return null;
  }

  private context(m: QueuedMessage, now: Date): MessageContext {
    const a = m.appointment;
    const askConfirmation =
      REMINDER_KINDS.includes(m.kind) && a?.status === AppointmentStatus.SCHEDULED && a.patientReply !== 'RESCHEDULE';
    return {
      patientName: m.patient.name,
      clinicName: m.clinic.name,
      professionalName: a ? (a.professional.docName ?? a.professional.name) : undefined,
      contactPhone: a?.professional.whatsappPhone,
      when: a ? describeWhen(a.startsAt, m.clinic.timezone, now) : undefined,
      meetingUrl: a?.videoCall ? a.meetingUrl : null,
      askConfirmation,
    };
  }

  /** Aviso ao profissional: aguardando aprovação (com o link do sistema) ou como fica o pagamento. */
  private async bookingSituation(m: QueuedMessage): Promise<string> {
    if (m.appointment?.status === AppointmentStatus.PENDING) {
      return `⏳ Aguardando a sua aprovação. Aprove ou recuse no sistema:\n${this.config.get('FRONTEND_URL', { infer: true })}`;
    }
    const appointment = m.appointmentId
      ? await this.prisma.appointment.findUnique({
          where: { id: m.appointmentId },
          select: {
            priceCents: true,
            packageId: true,
            payments: { where: { status: { in: ['PENDING', 'PAID'] } }, select: { status: true } },
            paymentItems: { where: { payment: { status: 'PAID' } }, select: { paymentId: true }, take: 1 },
          },
        })
      : null;
    if (!appointment) return '';
    if (appointment.payments.some((p) => p.status === 'PAID') || appointment.paymentItems.length) return 'Pagamento: já pago pelo link. ✅';
    if (appointment.packageId) return 'Pagamento: sessão do pacote do paciente.';
    if (appointment.payments.length) return 'Pagamento: o paciente abriu o link para pagar, mas ainda não concluiu.';
    return appointment.priceCents ? 'Pagamento: vai pagar depois.' : '';
  }

  /** Qual modelo de texto usar (o cancelamento da repetição inteira tem texto próprio; o lembrete do botão usa o de 24h). */
  private templateKey(m: QueuedMessage): TemplateKey {
    if (m.kind === 'CANCELED' && m.dedupeKey.startsWith('CANCELED_SERIES:')) return 'CANCELED_SERIES';
    if (m.kind === 'REMINDER_MANUAL') return 'REMINDER_24H';
    return m.kind;
  }

  /** Quantas sessões seguintes da repetição ficaram marcadas (aviso de agendamento). */
  private async withSeriesCount(m: QueuedMessage, ctx: MessageContext): Promise<MessageContext> {
    if (m.kind !== 'BOOKED' || !m.appointment?.seriesId) return ctx;
    const more = await this.prisma.appointment.count({
      where: { seriesId: m.appointment.seriesId, startsAt: { gt: m.appointment.startsAt }, status: { in: OPEN } },
    });
    return { ...ctx, moreInSeries: more };
  }

  // ---------- Respostas do paciente ----------

  async handleInbound({ jids, text }: InboundMessage): Promise<void> {
    if (!this.active) return;
    const keys = new Set(
      jids
        .map(jidPhone)
        .filter((p): p is string => !!p)
        .map(phoneKey),
    );
    // Última mensagem enviada a esta pessoa nos últimos 4 dias.
    const recent = await this.prisma.whatsAppMessage.findMany({
      where: { status: 'SENT', sentAt: { gt: new Date(Date.now() - 4 * 24 * HOUR) }, jid: { not: null } },
      orderBy: { sentAt: 'desc' },
      take: 500,
      include: messageInclude,
    });
    const mine = recent.filter((m) => jids.includes(m.jid!) || keys.has(phoneKey(jidPhone(m.jid) ?? '')));
    if (mine.length === 0) return; // não é paciente de nenhuma clínica: ninguém responde

    const choice = parseReply(text);
    const asking = mine.find(
      (m) => m.asksReply && m.appointment && OPEN.includes(m.appointment.status) && m.appointment.startsAt.getTime() > Date.now() - HOUR,
    );
    const replyTo = mine[0].jid!;
    if (!choice || !asking) {
      await this.sendNotice(replyTo, mine[0]);
      return;
    }
    await this.applyChoice(choice, asking, replyTo);
  }

  private async applyChoice(choice: 1 | 2 | 3, m: QueuedMessage, replyTo: string): Promise<void> {
    const id = m.appointmentId!;
    const now = new Date();
    if (choice === 1) {
      await this.prisma.appointment.updateMany({
        where: { id, status: { in: OPEN } },
        data: { status: AppointmentStatus.CONFIRMED, patientReply: 'CONFIRMED', patientRepliedAt: now },
      });
    } else if (choice === 2) {
      const before = await this.prisma.appointment.findUniqueOrThrow({ where: { id } });
      await this.prisma.appointment.update({ where: { id }, data: { status: AppointmentStatus.CANCELED, patientReply: 'CANCELED', patientRepliedAt: now } });
      if (before.googleEventId) await this.google.syncAfterUpdate(before);
    } else {
      await this.prisma.appointment.update({ where: { id }, data: { patientReply: 'RESCHEDULE', patientRepliedAt: now } });
    }
    const action = { 1: 'WHATSAPP_CONFIRMED', 2: 'WHATSAPP_CANCELED', 3: 'WHATSAPP_RESCHEDULE' }[choice];
    await this.audit.log({ clinicId: m.clinicId, action, entity: 'Appointment', entityId: id });
    // Respondeu: os próximos lembretes desta sessão não pedem resposta de novo.
    await this.prisma.whatsAppMessage.updateMany({ where: { appointmentId: id, asksReply: true }, data: { asksReply: false } });

    const key = ({ 1: 'REPLY_CONFIRMED', 2: 'REPLY_CANCELED', 3: 'REPLY_RESCHEDULE' } as const)[choice];
    const text = this.templates.render(key, templateValues(this.context(m, now)));
    await this.connection.sendText(replyTo, text).catch((e: Error) => this.logger.warn(`Falha ao responder: ${e.message}`));
  }

  private async sendNotice(jid: string, m: QueuedMessage): Promise<void> {
    const last = this.noticeSentAt.get(jid) ?? 0;
    if (Date.now() - last < 24 * HOUR) return;
    this.noticeSentAt.set(jid, Date.now());
    await this.connection
      .sendText(jid, this.templates.render('AUTOMATED_NOTICE', templateValues({ patientName: m.patient.name, clinicName: m.clinic.name, contactPhone: m.appointment?.professional.whatsappPhone })))
      .catch((e: Error) => this.logger.warn(`Falha ao responder: ${e.message}`));
  }

  // ---------- Painel da plataforma ----------

  async stats(): Promise<{
    sentToday: number;
    failedToday: number;
    pending: number;
    recentFailures: { kind: WaKind; error: string | null; createdAt: Date }[];
  }> {
    const since = new Date(Date.now() - 24 * HOUR);
    const [sentToday, failedToday, pending, recentFailures] = await Promise.all([
      this.prisma.whatsAppMessage.count({ where: { status: 'SENT', sentAt: { gt: since } } }),
      this.prisma.whatsAppMessage.count({ where: { status: 'FAILED', createdAt: { gt: since } } }),
      this.prisma.whatsAppMessage.count({ where: { status: 'PENDING' } }),
      this.prisma.whatsAppMessage.findMany({
        where: { status: 'FAILED' },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { kind: true, error: true, createdAt: true },
      }),
    ]);
    return { sentToday, failedToday, pending, recentFailures };
  }
}
