import { BadRequestException, ForbiddenException, GoneException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { AppointmentStatus, Clinic, PaymentKind, PaymentMethod, Prisma, Role } from '@prisma/client';
import { hkdfSync } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { decryptText, encryptText, randomToken, sha256Hex } from '../common/crypto';
import { sameState } from '../common/oauth-state-cookie';
import { zonedParts } from '../common/timezone';
import { Env } from '../config/env';
import { DemoService } from '../demo/demo.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildAuthUrl,
  createPreference,
  exchangeCode,
  FetchFn,
  getAccount,
  getPayment,
  grossUp,
  isTestToken,
  isValidSignature,
  MercadoPagoError,
  MpOAuthConfig,
  MpOAuthTokens,
  refreshTokens,
} from './mercadopago.client';
import { UpdatePaymentSettingsDto } from './payments.dto';
import { SettingsService } from '../settings/settings.service';
import { LimitsService } from '../billing/limits.service';
import { SendNowResult, WaOutboxService } from '../whatsapp/wa-outbox.service';

const LINK_DAYS = 30;
/** Tempo para concluir a autorização no Mercado Pago depois de clicar em "Conectar". */
const STATE_TTL_MS = 10 * 60_000;
/** A rotina diária renova a credencial quando faltam menos de 30 dias para vencer. */
const RENEW_BEFORE_MS = 30 * 86_400_000;

export type MpConnectResult = 'conectado' | 'cancelado' | 'erro';

export interface PaymentSettingsView {
  configured: boolean;
  /** O servidor tem a aplicação do sistema (botão "Conectar com Mercado Pago"). */
  oauthAvailable: boolean;
  /** Conectada pelo botão (renovação automática) ou colando o Access Token. */
  connectedVia: 'oauth' | 'manual' | null;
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
  /** Só quando pediram o envio: se foi pelo WhatsApp do sistema (senão a equipe envia pelo próprio WhatsApp). */
  whatsapp?: SendNowResult;
}

/** O que a página pública /pagar/<token> mostra ao paciente (sem dados sensíveis). */
export interface PublicPaymentView {
  clinicName: string;
  professionalName: string;
  patientFirstName: string;
  kind: PaymentKind;
  /** Mensalidade ou pacote: "Mensalidade de dezembro de 2026", "Pacote de 4 sessões". */
  title: string | null;
  /** Cobrança de uma sessão: o horário dela. */
  startsAt: string | null;
  /** Mensalidade: os horários das sessões cobradas. */
  sessions: string[];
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
    private readonly settings: SettingsService,
    private readonly limits: LimitsService,
    private readonly whatsapp: WaOutboxService,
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
      oauthAvailable: !!this.oauthConfig,
      connectedVia: token ? (clinic.mpRefreshTokenEnc ? 'oauth' : 'manual') : null,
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
        account = { mpAccessTokenEnc: encryptText(dto.accessToken, this.key), mpAccountName: accountName(me) };
      } catch (error) {
        if (error instanceof MercadoPagoError && error.status < 500) throw new BadRequestException('Access Token inválido: o Mercado Pago não reconheceu essa credencial.');
        throw new ServiceUnavailableException((error as Error).message);
      }
    }
    await this.prisma.clinic.update({
      where: { id: actor.clinicId },
      data: {
        ...account,
        // Token colado à mão substitui a conexão pelo botão (não há como renovar).
        ...(account && { mpRefreshTokenEnc: null, mpTokenExpiresAt: null }),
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
    await this.prisma.clinic.update({ where: { id: actor.clinicId }, data: { mpAccessTokenEnc: null, mpWebhookSecretEnc: null, mpAccountName: null, mpRefreshTokenEnc: null, mpTokenExpiresAt: null } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'DISCONNECT_PAYMENTS', entity: 'Clinic', entityId: actor.clinicId });
    return this.getSettings(actor);
  }

  // ---------- conexão pelo botão (OAuth) ----------

  get oauthConfig(): MpOAuthConfig | null {
    const clientId = this.settings.get('MERCADOPAGO_CLIENT_ID', { infer: true });
    const clientSecret = this.settings.get('MERCADOPAGO_CLIENT_SECRET', { infer: true });
    if (!clientId || !clientSecret) return null;
    const redirectUri =
      this.settings.get('MERCADOPAGO_REDIRECT_URI', { infer: true }) ?? `${this.config.get('PUBLIC_API_URL', { infer: true })}/mercadopago/callback`;
    return { clientId, clientSecret, redirectUri };
  }

  /** Inicia a conexão: guarda o hash de um "state" aleatório e devolve o endereço de autorização do Mercado Pago. */
  async startConnect(actor: AuthUser): Promise<{ url: string; state: string }> {
    const oauth = this.oauthConfig;
    if (!oauth) throw new ServiceUnavailableException('A conexão pelo botão do Mercado Pago não está configurada no servidor.');
    if (await this.demo.isDemoClinic(actor.clinicId)) {
      throw new ForbiddenException('Na conta de demonstração não é possível conectar uma conta de pagamento.');
    }
    const state = randomToken(32);
    await this.prisma.clinic.update({
      where: { id: actor.clinicId },
      data: { mpOAuthStateHash: sha256Hex(state), mpOAuthStateExpiresAt: new Date(Date.now() + STATE_TTL_MS), mpOAuthStateUserId: actor.id },
    });
    return { url: buildAuthUrl(oauth, state), state };
  }

  /**
   * Retorno da autorização. Chega como navegação vinda do Mercado Pago, sem os cookies de sessão (SameSite=Strict):
   * quem identifica a clínica é o "state" (aleatório, de uso único e com validade de 10 minutos).
   */
  async handleCallback(query: { code?: string; state?: string; error?: string; cookieState?: string }): Promise<MpConnectResult> {
    const oauth = this.oauthConfig;
    if (!oauth || typeof query.state !== 'string' || query.state.length > 200) return 'erro';

    const stateHash = sha256Hex(query.state);
    const clinic = await this.prisma.clinic.findFirst({
      where: { mpOAuthStateHash: stateHash, mpOAuthStateExpiresAt: { gt: new Date() } },
      select: { id: true, mpOAuthStateUserId: true },
    });
    // Uso único: o state é apagado antes de qualquer outra coisa.
    const { count } = await this.prisma.clinic.updateMany({
      where: { mpOAuthStateHash: stateHash },
      data: { mpOAuthStateHash: null, mpOAuthStateExpiresAt: null, mpOAuthStateUserId: null },
    });
    if (!clinic || count === 0) return 'erro';
    // Só conclui no mesmo navegador que clicou em "Conectar" (ver OAuthStateCookie).
    if (!sameState(query.state, query.cookieState)) return 'erro';
    if (query.error || typeof query.code !== 'string' || query.code.length > 500) return query.error === 'access_denied' ? 'cancelado' : 'erro';

    try {
      const tokens = await exchangeCode(this.fetchFn, oauth, query.code);
      const me = await getAccount(this.fetchFn, tokens.accessToken);
      await this.prisma.clinic.update({
        where: { id: clinic.id },
        data: {
          ...this.tokenData(tokens),
          mpAccountName: accountName(me),
          // A assinatura dos avisos era da aplicação própria da clínica; com o botão ela não se aplica.
          mpWebhookSecretEnc: null,
        },
      });
      await this.audit.log({ clinicId: clinic.id, userId: clinic.mpOAuthStateUserId, action: 'CONNECT_PAYMENTS', entity: 'Clinic', entityId: clinic.id });
      return 'conectado';
    } catch (error) {
      this.logger.warn(`Falha ao concluir a conexão com o Mercado Pago: ${(error as Error).message}`);
      return 'erro';
    }
  }

  /** Renova, todo dia de madrugada, as credenciais que vencem nos próximos 30 dias. */
  @Cron('30 4 * * *', { timeZone: 'America/Sao_Paulo' })
  async renewExpiringTokens(): Promise<void> {
    if (!this.oauthConfig) return;
    const clinics = await this.prisma.clinic.findMany({
      where: { mpRefreshTokenEnc: { not: null }, mpTokenExpiresAt: { lt: new Date(Date.now() + RENEW_BEFORE_MS) } },
    });
    for (const clinic of clinics) {
      try {
        await this.renew(clinic);
      } catch (error) {
        this.logger.warn(`Não foi possível renovar a credencial do Mercado Pago da clínica ${clinic.id}: ${(error as Error).message}`);
      }
    }
  }

  /** Credencial da clínica pronta para uso (renova na hora se já venceu ou vence hoje). */
  private async accessTokenFor(clinic: Clinic): Promise<string | null> {
    if (!clinic.mpAccessTokenEnc) return null;
    if (clinic.mpRefreshTokenEnc && clinic.mpTokenExpiresAt && clinic.mpTokenExpiresAt.getTime() < Date.now() + 86_400_000 && this.oauthConfig) {
      try {
        return await this.renew(clinic);
      } catch (error) {
        this.logger.warn(`Falha ao renovar a credencial do Mercado Pago: ${(error as Error).message}`);
      }
    }
    return decryptText(clinic.mpAccessTokenEnc, this.key);
  }

  private async renew(clinic: Clinic): Promise<string> {
    const oauth = this.oauthConfig;
    if (!oauth || !clinic.mpRefreshTokenEnc) throw new Error('sem credencial para renovar');
    const tokens = await refreshTokens(this.fetchFn, oauth, decryptText(clinic.mpRefreshTokenEnc, this.key));
    // Só grava se ninguém mudou a conexão no meio do caminho (desconectou ou conectou outra conta).
    await this.prisma.clinic.updateMany({
      where: { id: clinic.id, mpRefreshTokenEnc: clinic.mpRefreshTokenEnc },
      data: this.tokenData({ ...tokens, refreshToken: tokens.refreshToken ?? decryptText(clinic.mpRefreshTokenEnc, this.key) }),
    });
    return tokens.accessToken;
  }

  private tokenData(tokens: MpOAuthTokens) {
    return {
      mpAccessTokenEnc: encryptText(tokens.accessToken, this.key),
      mpRefreshTokenEnc: tokens.refreshToken ? encryptText(tokens.refreshToken, this.key) : null,
      mpTokenExpiresAt: tokens.refreshToken ? tokens.expiresAt : null,
    };
  }

  // ---------- link de cobrança do atendimento ----------

  /** Cria (ou atualiza) a cobrança do atendimento e devolve o link da página de pagamento. */
  async createLink(actor: AuthUser, appointmentId: string, sendWhatsApp = false): Promise<PaymentLinkView> {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, clinicId: actor.clinicId },
      include: {
        clinic: true,
        financialEntries: { where: { type: 'INCOME', canceledAt: null }, select: { id: true } },
        paymentItems: { where: { payment: { status: { in: ['PENDING', 'PAID'] } } }, select: { payment: { select: { period: true } } }, take: 1 },
      },
    });
    if (!appointment) throw new NotFoundException('Agendamento não encontrado');
    if (appointment.packageId) throw new BadRequestException('Esta sessão faz parte de um pacote: a cobrança é a do pacote, na ficha do paciente.');
    if (appointment.paymentItems.length) throw new BadRequestException('Esta sessão já está na cobrança da mensalidade do paciente.');
    if (actor.role === Role.PROFESSIONAL && appointment.professionalId !== actor.id) {
      throw new ForbiddenException('Você só pode cobrar atendimentos da sua agenda');
    }
    if (!appointment.clinic.mpAccessTokenEnc) {
      throw new BadRequestException('Configure o Mercado Pago em Clínica → Pagamentos para cobrar por link.');
    }
    if (!appointment.priceCents || appointment.priceCents <= 0) throw new BadRequestException('Informe o valor do atendimento antes de cobrar.');
    if (appointment.status === AppointmentStatus.CANCELED) throw new BadRequestException('Atendimento cancelado.');
    if (appointment.financialEntries.length > 0) throw new BadRequestException('Este atendimento já está pago.');

    const payment = (await this.upsertPayment(appointment.clinic, appointment, appointment.priceCents, 'throw'))!;
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE_PAYMENT_LINK', entity: 'Appointment', entityId: appointmentId });
    const whatsapp = sendWhatsApp ? await this.whatsapp.onPaymentLink(appointmentId, payment.id) : undefined;
    if (whatsapp?.sent) {
      await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'WHATSAPP_PAYMENT_SENT', entity: 'Appointment', entityId: appointmentId });
    }
    return {
      url: `${this.config.get('FRONTEND_URL', { infer: true })}/pagar/${payment.token}`,
      baseCents: payment.baseCents,
      pixCents: payment.pixCents,
      cardCents: payment.cardCents,
      whatsapp,
    };
  }

  /**
   * Paciente que agendou pela página pública e quer pagar na hora: cria a cobrança do atendimento
   * e devolve o token da página /pagar. Sem Mercado Pago conectado ou sem valor, não há cobrança (null).
   */
  async createForOnlineBooking(clinicId: string, appointmentId: string): Promise<string | null> {
    const appointment = await this.prisma.appointment.findFirst({ where: { id: appointmentId, clinicId }, include: { clinic: true } });
    if (!appointment?.clinic.mpAccessTokenEnc || !appointment.priceCents || appointment.priceCents <= 0) return null;
    // Sessão coberta por pacote: não há o que pagar agora.
    if (appointment.packageId) return null;
    // Sem cobranças disponíveis hoje no plano: o paciente fica agendado e paga depois ("A receber").
    const payment = await this.upsertPayment(appointment.clinic, appointment, appointment.priceCents, 'skip');
    if (!payment) return null;
    await this.audit.log({ clinicId, userId: null, action: 'CREATE_PAYMENT_LINK', entity: 'Appointment', entityId: appointmentId });
    return payment.token;
  }

  /**
   * Reaproveita a cobrança em aberto (o link já enviado continua valendo, com o valor atualizado).
   * Cobrança nova conta no limite diário do plano: 'throw' avisa quem cobrou; 'skip' devolve null.
   */
  private async upsertPayment(
    clinic: Clinic,
    appointment: { id: string; patientId: string; professionalId: string },
    priceCents: number,
    onLimit: 'throw' | 'skip',
  ) {
    const appointmentId = appointment.id;
    const amounts = { baseCents: priceCents, ...chargeAmounts(clinic, priceCents) };
    const pending = await this.prisma.payment.findFirst({ where: { appointmentId, status: 'PENDING' }, orderBy: { createdAt: 'desc' } });
    if (pending) return this.prisma.payment.update({ where: { id: pending.id }, data: amounts });
    if (onLimit === 'throw') await this.limits.assertCanCreatePaymentLink(clinic.id);
    else if ((await this.limits.paymentLinksLeftToday(clinic.id)) === 0) return null;
    return this.prisma.payment.create({
      data: {
        ...amounts,
        clinicId: clinic.id,
        appointmentId,
        patientId: appointment.patientId,
        professionalId: appointment.professionalId,
        token: randomToken(32),
      },
    });
  }

  // ---------- página pública do paciente ----------

  async getPublic(token: string): Promise<PublicPaymentView> {
    let payment = await this.findByToken(token);
    if (payment.kind === 'MONTHLY' && payment.status === 'PENDING') {
      await this.refreshMonthly(payment.id);
      payment = await this.findByToken(token);
    }
    const { appointment, clinic } = payment;
    const expired = payment.status === 'PENDING' && payment.expiresAt < new Date();
    const professional = payment.professional ?? appointment?.professional;
    const patientName = payment.patient?.name ?? appointment?.patient.name ?? '';
    return {
      clinicName: clinic.name,
      professionalName: professional ? (professional.docName ?? professional.name) : '',
      patientFirstName: patientName.split(' ')[0],
      kind: payment.kind,
      title: chargeTitle(payment),
      startsAt: appointment?.startsAt.toISOString() ?? null,
      sessions: payment.items.map((i) => i.appointment.startsAt.toISOString()).sort(),
      timezone: clinic.timezone,
      // REFUNDED hoje só existe nas assinaturas; se um dia aparecer aqui, a página mostra como cancelada.
      status: expired ? 'EXPIRED' : payment.status === 'REFUNDED' ? 'CANCELED' : payment.status,
      pixCents: payment.pixCents,
      cardCents: payment.cardCents,
      passFees: clinic.paymentsPassFees,
    };
  }

  /** Paciente escolheu PIX ou cartão: cria a página do Mercado Pago com o valor dessa forma. */
  async checkout(token: string, method: 'PIX' | 'CARD'): Promise<{ url: string }> {
    let payment = await this.findByToken(token);
    if (payment.kind === 'MONTHLY' && payment.status === 'PENDING') {
      await this.refreshMonthly(payment.id);
      payment = await this.findByToken(token);
    }
    if (payment.status === 'PAID') throw new BadRequestException('Esta cobrança já está paga.');
    if (payment.status === 'CANCELED' || payment.expiresAt < new Date()) throw new GoneException('Este link de pagamento expirou. Peça um novo à clínica.');
    const accessToken = await this.accessTokenFor(payment.clinic);
    if (!accessToken) throw new ServiceUnavailableException('A clínica não está recebendo pagamentos online no momento.');

    const publicApi = this.config.get('PUBLIC_API_URL', { infer: true });
    const frontend = this.config.get('FRONTEND_URL', { infer: true });
    const title = payment.appointment
      ? `Atendimento ${zonedParts(payment.appointment.startsAt, payment.clinic.timezone).ymd.split('-').reverse().join('/')}`
      : (chargeTitle(payment) ?? 'Sessões');
    try {
      const url = await createPreference(this.fetchFn, accessToken, {
        title: `${title} - ${payment.clinic.name}`.slice(0, 250),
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

  /**
   * Mensalidade em aberto: sessões canceladas depois da cobrança saem dela (e o valor diminui).
   * Sem nenhuma sessão, a cobrança é cancelada.
   */
  async refreshMonthly(paymentId: string): Promise<void> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { clinic: true, items: { include: { appointment: { select: { status: true } } } } },
    });
    if (!payment || payment.kind !== 'MONTHLY' || payment.status !== 'PENDING') return;
    const gone = payment.items.filter((i) => i.appointment.status === AppointmentStatus.CANCELED);
    if (!gone.length) return;
    const kept = payment.items.filter((i) => i.appointment.status !== AppointmentStatus.CANCELED);
    const baseCents = kept.reduce((sum, i) => sum + i.amountCents, 0);
    await this.prisma.$transaction([
      this.prisma.paymentItem.deleteMany({ where: { paymentId, appointmentId: { in: gone.map((i) => i.appointmentId) } } }),
      this.prisma.payment.update({
        where: { id: paymentId },
        data: kept.length ? { baseCents, ...chargeAmounts(payment.clinic, baseCents) } : { status: 'CANCELED' },
      }),
    ]);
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

    // Com a chave secreta configurada, todo aviso precisa vir assinado (sem assinatura também é recusado).
    // O Mercado Pago reenvia avisos recusados, então um aviso legítimo não se perde por isso.
    if (clinic.mpWebhookSecretEnc) {
      const secret = decryptText(clinic.mpWebhookSecretEnc, this.key);
      if (!input.signature || !isValidSignature(secret, input.signature, input.requestId ?? '', input.dataId)) {
        throw new UnauthorizedException('Assinatura inválida');
      }
    }

    // Se a consulta falhar, o erro devolve 5xx e o Mercado Pago reenvia o aviso depois.
    const accessToken = await this.accessTokenFor(clinic);
    if (!accessToken) return;
    const mp = await getPayment(this.fetchFn, accessToken, input.dataId);
    if (mp.status !== 'approved' || !mp.external_reference) return;

    const payment = await this.prisma.payment.findFirst({ where: { id: mp.external_reference, clinicId: clinic.id } });
    if (!payment) return;

    const paidCents = Math.round(mp.transaction_amount * 100);
    const expected = CARD_TYPES.has(mp.payment_type_id) ? payment.cardCents : payment.pixCents;
    if (paidCents < Math.min(expected, payment.pixCents)) {
      this.logger.warn(`Pagamento ${mp.id} com valor menor que o cobrado (${paidCents} < ${expected}); não lançado`);
      return;
    }
    const feeCents = Math.round((mp.fee_details ?? []).reduce((sum, f) => sum + (f.amount ?? 0), 0) * 100);
    await this.settle(payment.id, { paidCents, feeCents, method: methodFrom(mp.payment_type_id), mpPaymentId: String(mp.id), via: 'Mercado Pago' });
  }

  /**
   * Dá baixa numa cobrança (pelo aviso do Mercado Pago ou registrada pela equipe): cobrança paga e receita no financeiro.
   * Sessão: uma receita ligada ao atendimento. Mensalidade: uma receita por sessão (cada uma fica "Paga").
   * Pacote: uma receita do pacote, que passa a cobrir as sessões dele. Devolve false se já estava paga.
   */
  async settle(
    paymentId: string,
    data: { paidCents: number; feeCents: number; method: PaymentMethod; mpPaymentId?: string; via: string; actorId?: string },
  ): Promise<boolean> {
    const payment = await this.prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: {
        clinic: { select: { timezone: true } },
        appointment: { select: { id: true, patientId: true, professionalId: true } },
        items: { include: { appointment: { select: { id: true, professionalId: true } } }, orderBy: { appointment: { startsAt: 'asc' } } },
        package: { select: { id: true, sessions: true } },
      },
    });
    const today = zonedParts(new Date(), payment.clinic.timezone).ymd;
    const date = new Date(`${today}T00:00:00.000Z`);
    const { paidCents, feeCents, method } = data;
    const responsible = payment.professionalId ?? payment.appointment?.professionalId ?? payment.items[0]?.appointment.professionalId;
    if (!responsible) throw new BadRequestException('Cobrança sem profissional');
    const base = { clinicId: payment.clinicId, type: 'INCOME' as const, method, date, patientId: payment.patientId ?? payment.appointment?.patientId };
    const title = chargeTitle(payment);

    const incomes: Prisma.FinancialEntryCreateManyInput[] = [];
    if (payment.kind === 'MONTHLY') {
      // O valor pago (com a taxa repassada, se houver) é dividido entre as sessões na proporção de cada uma.
      let left = paidCents;
      payment.items.forEach((item, index) => {
        const last = index === payment.items.length - 1;
        const share = last ? left : Math.round((paidCents * item.amountCents) / Math.max(payment.baseCents, 1));
        left -= share;
        incomes.push({
          ...base,
          amountCents: share,
          category: 'Sessão',
          description: `${title} (${data.via})`.slice(0, 255),
          appointmentId: item.appointment.id,
          professionalId: item.appointment.professionalId,
          createdById: data.actorId ?? item.appointment.professionalId,
        });
      });
    } else if (payment.kind === 'PACKAGE') {
      incomes.push({
        ...base,
        amountCents: paidCents,
        category: 'Pacote de sessões',
        description: `${title} (${data.via})`.slice(0, 255),
        professionalId: responsible,
        createdById: data.actorId ?? responsible,
      });
    } else {
      incomes.push({
        ...base,
        amountCents: paidCents,
        category: 'Sessão',
        description: data.via === 'Mercado Pago' ? 'Pago pelo link (Mercado Pago)' : `Cobrança registrada (${data.via})`,
        appointmentId: payment.appointmentId,
        professionalId: responsible,
        createdById: data.actorId ?? responsible,
      });
    }

    const processed = await this.prisma.$transaction(async (tx) => {
      // Só o primeiro aviso dá baixa (o Mercado Pago pode repetir o mesmo aviso).
      const { count } = await tx.payment.updateMany({
        where: { id: payment.id, status: 'PENDING' },
        data: { status: 'PAID', method, paidCents, feeCents, mpPaymentId: data.mpPaymentId, paidAt: new Date() },
      });
      if (count === 0) return false;
      await tx.financialEntry.createMany({ data: incomes });
      if (feeCents > 0) {
        await tx.financialEntry.create({
          data: {
            clinicId: payment.clinicId,
            type: 'EXPENSE',
            amountCents: feeCents,
            method: 'OTHER',
            category: 'Taxas de pagamento',
            description: 'Taxa do Mercado Pago',
            date,
            appointmentId: payment.appointmentId,
            professionalId: responsible,
            createdById: data.actorId ?? responsible,
          },
        });
      }
      if (payment.package) await tx.sessionPackage.update({ where: { id: payment.package.id }, data: { paidAt: new Date() } });
      return true;
    });
    if (processed) {
      await this.audit.log({
        clinicId: payment.clinicId,
        userId: data.actorId ?? null,
        action: 'PAYMENT_RECEIVED',
        entity: payment.appointmentId ? 'Appointment' : 'Payment',
        entityId: payment.appointmentId ?? payment.id,
      });
    }
    return processed;
  }

  private async findByToken(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException('Link de pagamento não encontrado');
    const professional = { select: { name: true, docName: true } };
    const payment = await this.prisma.payment.findUnique({
      where: { token },
      include: {
        clinic: true,
        appointment: { include: { patient: { select: { name: true } }, professional } },
        patient: { select: { name: true } },
        professional,
        package: { select: { sessions: true } },
        items: { select: { appointment: { select: { startsAt: true } } } },
      },
    });
    if (!payment) throw new NotFoundException('Link de pagamento não encontrado');
    return payment;
  }
}

const MONTH_NAMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "Mensalidade de dezembro de 2026" / "Pacote de 4 sessões" (null na cobrança de uma sessão). */
export function chargeTitle(payment: { kind: PaymentKind; period: string | null; package?: { sessions: number } | null }): string | null {
  if (payment.kind === 'MONTHLY' && payment.period) {
    const [year, month] = payment.period.split('-');
    return `Mensalidade de ${MONTH_NAMES[Number(month) - 1]} de ${year}`;
  }
  if (payment.kind === 'PACKAGE') return `Pacote de ${payment.package?.sessions ?? ''} sessões`.replace('  ', ' ');
  return null;
}

/** Valores do PIX e do cartão (com a taxa repassada, se a clínica escolheu) e o vencimento do link. */
export function chargeAmounts(clinic: Pick<Clinic, 'paymentsPassFees' | 'pixFeeBps' | 'cardFeeBps'>, baseCents: number) {
  return {
    pixCents: clinic.paymentsPassFees ? grossUp(baseCents, clinic.pixFeeBps) : baseCents,
    cardCents: clinic.paymentsPassFees ? grossUp(baseCents, clinic.cardFeeBps) : baseCents,
    expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000),
  };
}

function accountName(me: { id: number; nickname?: string; email?: string }): string {
  return (me.nickname ?? me.email ?? `Conta ${me.id}`).slice(0, 120);
}
