import { BadRequestException, ForbiddenException, GoneException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppointmentStatus, PaymentMethod, Role } from '@prisma/client';
import { hkdfSync } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { decryptText, encryptText, randomToken } from '../common/crypto';
import { zonedParts } from '../common/timezone';
import { Env } from '../config/env';
import { DemoService } from '../demo/demo.service';
import { PrismaService } from '../prisma/prisma.service';
import { createPreference, FetchFn, getAccount, getPayment, grossUp, isTestToken, isValidSignature, MercadoPagoError } from './mercadopago.client';
import { UpdatePaymentSettingsDto } from './payments.dto';

const LINK_DAYS = 30;

export interface PaymentSettingsView {
  configured: boolean;
  accountName: string | null;
  testMode: boolean;
  webhookSecretSet: boolean;
  passFees: boolean;
  pixFeePercent: number;
  cardFeePercent: number;
}

export interface PaymentLinkView {
  url: string;
  baseCents: number;
  pixCents: number;
  cardCents: number;
}

/** O que a página pública /pagar/<token> mostra ao paciente (sem dados sensíveis). */
export interface PublicPaymentView {
  clinicName: string;
  professionalName: string;
  patientFirstName: string;
  startsAt: string;
  timezone: string;
  status: 'PENDING' | 'PAID' | 'CANCELED' | 'EXPIRED';
  pixCents: number;
  cardCents: number;
  passFees: boolean;
}

export interface WebhookInput {
  clinicId: string;
  type?: string;
  dataId?: string;
  signature?: string;
  requestId?: string;
}

const CARD_TYPES = new Set(['credit_card', 'debit_card', 'prepaid_card']);

function methodFrom(paymentTypeId: string): PaymentMethod {
  if (paymentTypeId === 'bank_transfer') return PaymentMethod.PIX;
  if (paymentTypeId === 'credit_card') return PaymentMethod.CREDIT_CARD;
  if (paymentTypeId === 'debit_card' || paymentTypeId === 'prepaid_card') return PaymentMethod.DEBIT_CARD;
  return PaymentMethod.OTHER;
}

/**
 * Cobrança dos atendimentos por link (Mercado Pago, PIX ou cartão).
 * O aviso do Mercado Pago (webhook) nunca é tomado como verdade: o pagamento é sempre consultado
 * na API com a credencial da clínica antes de lançar no financeiro.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly key: Buffer;
  /** Substituível nos testes para simular o Mercado Pago. */
  fetchFn: FetchFn = fetch;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    private readonly demo: DemoService,
  ) {
    const recordsKeyBase64: string = config.get('RECORDS_ENCRYPTION_KEY', { infer: true });
    this.key = Buffer.from(hkdfSync('sha256', Buffer.from(recordsKeyBase64, 'base64'), Buffer.alloc(0), 'mercadopago-credentials', 32));
  }

  // ---------- configurações da clínica ----------

  async getSettings(actor: AuthUser): Promise<PaymentSettingsView> {
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId } });
    const token = clinic.mpAccessTokenEnc ? decryptText(clinic.mpAccessTokenEnc, this.key) : null;
    return {
      configured: !!token,
      accountName: clinic.mpAccountName,
      testMode: token ? isTestToken(token) : false,
      webhookSecretSet: !!clinic.mpWebhookSecretEnc,
      passFees: clinic.paymentsPassFees,
      pixFeePercent: clinic.pixFeeBps / 100,
      cardFeePercent: clinic.cardFeeBps / 100,
    };
  }

  async updateSettings(actor: AuthUser, dto: UpdatePaymentSettingsDto): Promise<PaymentSettingsView> {
    if ((dto.accessToken || dto.webhookSecret) && (await this.demo.isDemoClinic(actor.clinicId))) {
      throw new ForbiddenException('Na conta de demonstração não é possível conectar uma conta de pagamento.');
    }
    let account: { mpAccessTokenEnc: string; mpAccountName: string } | undefined;
    if (dto.accessToken) {
      try {
        const me = await getAccount(this.fetchFn, dto.accessToken);
        account = { mpAccessTokenEnc: encryptText(dto.accessToken, this.key), mpAccountName: (me.nickname ?? me.email ?? `Conta ${me.id}`).slice(0, 120) };
      } catch (error) {
        if (error instanceof MercadoPagoError && error.status < 500) throw new BadRequestException('Access Token inválido: o Mercado Pago não reconheceu essa credencial.');
        throw new ServiceUnavailableException((error as Error).message);
      }
    }
    await this.prisma.clinic.update({
      where: { id: actor.clinicId },
      data: {
        ...account,
        ...(dto.webhookSecret && { mpWebhookSecretEnc: encryptText(dto.webhookSecret, this.key) }),
        paymentsPassFees: dto.passFees,
        pixFeeBps: dto.pixFeePercent !== undefined ? Math.round(dto.pixFeePercent * 100) : undefined,
        cardFeeBps: dto.cardFeePercent !== undefined ? Math.round(dto.cardFeePercent * 100) : undefined,
      },
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE_PAYMENTS', entity: 'Clinic', entityId: actor.clinicId });
    return this.getSettings(actor);
  }

  async disconnect(actor: AuthUser): Promise<PaymentSettingsView> {
    await this.prisma.clinic.update({ where: { id: actor.clinicId }, data: { mpAccessTokenEnc: null, mpWebhookSecretEnc: null, mpAccountName: null } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'DISCONNECT_PAYMENTS', entity: 'Clinic', entityId: actor.clinicId });
    return this.getSettings(actor);
  }

  // ---------- link de cobrança do atendimento ----------

  /** Cria (ou atualiza) a cobrança do atendimento e devolve o link da página de pagamento. */
  async createLink(actor: AuthUser, appointmentId: string): Promise<PaymentLinkView> {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, clinicId: actor.clinicId },
      include: { clinic: true, financialEntries: { where: { type: 'INCOME', canceledAt: null }, select: { id: true } } },
    });
    if (!appointment) throw new NotFoundException('Agendamento não encontrado');
    if (actor.role === Role.PROFESSIONAL && appointment.professionalId !== actor.id) {
      throw new ForbiddenException('Você só pode cobrar atendimentos da sua agenda');
    }
    if (!appointment.clinic.mpAccessTokenEnc) {
      throw new BadRequestException('Configure o Mercado Pago em Clínica → Pagamentos para cobrar por link.');
    }
    if (!appointment.priceCents || appointment.priceCents <= 0) throw new BadRequestException('Informe o valor do atendimento antes de cobrar.');
    if (appointment.status === AppointmentStatus.CANCELED) throw new BadRequestException('Atendimento cancelado.');
    if (appointment.financialEntries.length > 0) throw new BadRequestException('Este atendimento já está pago.');

    const { clinic } = appointment;
    const amounts = {
      baseCents: appointment.priceCents,
      pixCents: clinic.paymentsPassFees ? grossUp(appointment.priceCents, clinic.pixFeeBps) : appointment.priceCents,
      cardCents: clinic.paymentsPassFees ? grossUp(appointment.priceCents, clinic.cardFeeBps) : appointment.priceCents,
      expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000),
    };

    // Reaproveita a cobrança em aberto (o link já enviado continua valendo, com o valor atualizado).
    const pending = await this.prisma.payment.findFirst({ where: { appointmentId, status: 'PENDING' }, orderBy: { createdAt: 'desc' } });
    const payment = pending
      ? await this.prisma.payment.update({ where: { id: pending.id }, data: amounts })
      : await this.prisma.payment.create({ data: { ...amounts, clinicId: actor.clinicId, appointmentId, token: randomToken(32) } });

    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE_PAYMENT_LINK', entity: 'Appointment', entityId: appointmentId });
    return {
      url: `${this.config.get('FRONTEND_URL', { infer: true })}/pagar/${payment.token}`,
      baseCents: payment.baseCents,
      pixCents: payment.pixCents,
      cardCents: payment.cardCents,
    };
  }

  // ---------- página pública do paciente ----------

  async getPublic(token: string): Promise<PublicPaymentView> {
    const payment = await this.findByToken(token);
    const { appointment, clinic } = payment;
    const expired = payment.status === 'PENDING' && payment.expiresAt < new Date();
    return {
      clinicName: clinic.name,
      professionalName: appointment.professional.docName ?? appointment.professional.name,
      patientFirstName: appointment.patient.name.split(' ')[0],
      startsAt: appointment.startsAt.toISOString(),
      timezone: clinic.timezone,
      status: expired ? 'EXPIRED' : payment.status,
      pixCents: payment.pixCents,
      cardCents: payment.cardCents,
      passFees: clinic.paymentsPassFees,
    };
  }

  /** Paciente escolheu PIX ou cartão: cria a página do Mercado Pago com o valor dessa forma. */
  async checkout(token: string, method: 'PIX' | 'CARD'): Promise<{ url: string }> {
    const payment = await this.findByToken(token);
    if (payment.status === 'PAID') throw new BadRequestException('Este atendimento já está pago.');
    if (payment.status === 'CANCELED' || payment.expiresAt < new Date()) throw new GoneException('Este link de pagamento expirou. Peça um novo à clínica.');
    if (!payment.clinic.mpAccessTokenEnc) throw new ServiceUnavailableException('A clínica não está recebendo pagamentos online no momento.');

    const accessToken = decryptText(payment.clinic.mpAccessTokenEnc, this.key);
    const publicApi = this.config.get('PUBLIC_API_URL', { infer: true });
    const frontend = this.config.get('FRONTEND_URL', { infer: true });
    const when = zonedParts(payment.appointment.startsAt, payment.clinic.timezone).ymd.split('-').reverse().join('/');
    try {
      const url = await createPreference(this.fetchFn, accessToken, {
        title: `Atendimento ${when} - ${payment.clinic.name}`.slice(0, 250),
        amountCents: method === 'PIX' ? payment.pixCents : payment.cardCents,
        method,
        externalReference: payment.id,
        notificationUrl: `${publicApi}/public/payments/mercadopago/${payment.clinicId}`,
        backUrl: `${frontend}/pagar/${payment.token}`,
        expiresAt: payment.expiresAt,
      });
      return { url };
    } catch (error) {
      this.logger.warn(`Falha ao criar pagamento no Mercado Pago: ${(error as Error).message}`);
      throw new ServiceUnavailableException('Não foi possível abrir o pagamento agora. Tente de novo em instantes.');
    }
  }

  // ---------- aviso do Mercado Pago ----------

  /**
   * Recebe o aviso, confere o pagamento direto no Mercado Pago e, se aprovado, dá baixa:
   * cobrança paga, receita no financeiro (e a taxa do Mercado Pago como despesa).
   */
  async handleWebhook(input: WebhookInput): Promise<void> {
    if (input.type && input.type !== 'payment') return;
    if (!input.dataId || !/^\d{1,30}$/.test(input.dataId)) return;

    const clinic = await this.prisma.clinic.findUnique({ where: { id: input.clinicId } });
    if (!clinic?.mpAccessTokenEnc) return;

    if (clinic.mpWebhookSecretEnc && input.signature) {
      const secret = decryptText(clinic.mpWebhookSecretEnc, this.key);
      if (!isValidSignature(secret, input.signature, input.requestId ?? '', input.dataId)) throw new UnauthorizedException('Assinatura inválida');
    }

    // Se a consulta falhar, o erro devolve 5xx e o Mercado Pago reenvia o aviso depois.
    const mp = await getPayment(this.fetchFn, decryptText(clinic.mpAccessTokenEnc, this.key), input.dataId);
    if (mp.status !== 'approved' || !mp.external_reference) return;

    const payment = await this.prisma.payment.findFirst({
      where: { id: mp.external_reference, clinicId: clinic.id },
      include: { appointment: true },
    });
    if (!payment) return;

    const paidCents = Math.round(mp.transaction_amount * 100);
    const expected = CARD_TYPES.has(mp.payment_type_id) ? payment.cardCents : payment.pixCents;
    if (paidCents < Math.min(expected, payment.pixCents)) {
      this.logger.warn(`Pagamento ${mp.id} com valor menor que o cobrado (${paidCents} < ${expected}); não lançado`);
      return;
    }
    const feeCents = Math.round((mp.fee_details ?? []).reduce((sum, f) => sum + (f.amount ?? 0), 0) * 100);
    const method = methodFrom(mp.payment_type_id);
    const today = zonedParts(new Date(), clinic.timezone).ymd;
    const date = new Date(`${today}T00:00:00.000Z`);
    const { appointment } = payment;

    const processed = await this.prisma.$transaction(async (tx) => {
      // Só o primeiro aviso dá baixa (o Mercado Pago pode repetir o mesmo aviso).
      const { count } = await tx.payment.updateMany({
        where: { id: payment.id, status: 'PENDING' },
        data: { status: 'PAID', method, paidCents, feeCents, mpPaymentId: String(mp.id), paidAt: new Date() },
      });
      if (count === 0) return false;
      await tx.financialEntry.create({
        data: {
          clinicId: clinic.id,
          type: 'INCOME',
          amountCents: paidCents,
          method,
          category: 'Consulta',
          description: 'Pago pelo link (Mercado Pago)',
          date,
          patientId: appointment.patientId,
          appointmentId: appointment.id,
          professionalId: appointment.professionalId,
          createdById: appointment.professionalId,
        },
      });
      if (feeCents > 0) {
        await tx.financialEntry.create({
          data: {
            clinicId: clinic.id,
            type: 'EXPENSE',
            amountCents: feeCents,
            method: 'OTHER',
            category: 'Taxas de pagamento',
            description: 'Taxa do Mercado Pago',
            date,
            appointmentId: appointment.id,
            professionalId: appointment.professionalId,
            createdById: appointment.professionalId,
          },
        });
      }
      return true;
    });
    if (processed) {
      await this.audit.log({ clinicId: clinic.id, userId: null, action: 'PAYMENT_RECEIVED', entity: 'Appointment', entityId: appointment.id });
    }
  }

  private async findByToken(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException('Link de pagamento não encontrado');
    const payment = await this.prisma.payment.findUnique({
      where: { token },
      include: { clinic: true, appointment: { include: { patient: { select: { name: true } }, professional: { select: { name: true, docName: true } } } } },
    });
    if (!payment) throw new NotFoundException('Link de pagamento não encontrado');
    return payment;
  }
}
