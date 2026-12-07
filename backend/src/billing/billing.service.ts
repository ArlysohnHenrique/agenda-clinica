import { BadRequestException, ForbiddenException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BillingCycle, PaymentMethod, PlatformPricing } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { Env } from '../config/env';
import { DemoService } from '../demo/demo.service';
import { EmailService } from '../email/email.service';
import { subscriptionRefundMessage } from '../email/templates';
import { createPreference, FetchFn, getPayment, grossUp, MpPayment } from '../payments/mercadopago.client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LimitsService } from './limits.service';
import { basePrice, effectivePlan, limitsFor, nextPeriod, PAID_PLANS, PaidPlan } from './plans';

/** Prazo para pagar uma cobrança de assinatura criada. */
const CHARGE_TTL_MS = 3 * 86_400_000;
const CARD_TYPES = new Set(['credit_card', 'debit_card', 'prepaid_card']);

function methodFrom(paymentTypeId: string): PaymentMethod {
  if (paymentTypeId === 'bank_transfer') return PaymentMethod.PIX;
  if (paymentTypeId === 'credit_card') return PaymentMethod.CREDIT_CARD;
  if (paymentTypeId === 'debit_card' || paymentTypeId === 'prepaid_card') return PaymentMethod.DEBIT_CARD;
  return PaymentMethod.OTHER;
}

export interface PriceOption {
  plan: PaidPlan;
  cycle: BillingCycle;
  baseCents: number;
  pixCents: number;
  cardCents: number;
}

export interface PublicPricing {
  trialDays: number;
  /** Taxas somadas ao valor quando a plataforma repassa a taxa do Mercado Pago; null = sem repasse. */
  fees: { pixFeeBps: number; cardFeeBps: number } | null;
  free: { maxPatients: number; dailyPaymentLinks: number; dailyMeetings: number };
  professional: { monthlyCents: number; annualCents: number; maxProfessionals: number; maxReceptionists: number };
  clinic: { monthlyCents: number; annualCents: number; maxProfessionals: number };
}

/**
 * Assinatura do sistema: a clínica paga pelo Mercado Pago da plataforma (PLATFORM_MP_ACCESS_TOKEN)
 * e o plano é ativado ou estendido sozinho quando o pagamento é aprovado.
 * O aviso do Mercado Pago nunca é tomado como verdade: o pagamento é consultado na API antes.
 */
@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);
  /** Substituível nos testes. */
  fetchFn: FetchFn = fetch;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<Env, true>,
    private readonly demo: DemoService,
    private readonly audit: AuditService,
    private readonly limits: LimitsService,
    private readonly email: EmailService,
  ) {}

  async pricing(): Promise<PlatformPricing> {
    return this.prisma.platformPricing.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  }

  /** Preços, limites e dias de teste para a página de apresentação (público: nada da clínica nem da plataforma além disso). */
  async publicPricing(): Promise<PublicPricing> {
    const p = await this.pricing();
    return {
      trialDays: p.trialDays,
      fees: p.passFees ? { pixFeeBps: p.pixFeeBps, cardFeeBps: p.cardFeeBps } : null,
      free: { maxPatients: p.freeMaxPatients, dailyPaymentLinks: p.freeDailyPaymentLinks, dailyMeetings: p.freeDailyMeetings },
      professional: { monthlyCents: p.proMonthlyCents, annualCents: p.proAnnualCents, maxProfessionals: p.proMaxProfessionals, maxReceptionists: p.proMaxReceptionists },
      clinic: { monthlyCents: p.clinicMonthlyCents, annualCents: p.clinicAnnualCents, maxProfessionals: p.clinicMaxProfessionals },
    };
  }

  options(pricing: PlatformPricing): PriceOption[] {
    return PAID_PLANS.flatMap((plan) =>
      (['MONTHLY', 'ANNUAL'] as const).map((cycle) => {
        const baseCents = basePrice(pricing, plan, cycle);
        return {
          plan,
          cycle,
          baseCents,
          pixCents: pricing.passFees ? grossUp(baseCents, pricing.pixFeeBps) : baseCents,
          cardCents: pricing.passFees ? grossUp(baseCents, pricing.cardFeeBps) : baseCents,
        };
      }),
    );
  }

  /** Tela "Assinatura" da clínica. */
  async status(actor: AuthUser) {
    const [clinic, pricing, charges, usage, demo] = await Promise.all([
      this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { plan: true, planCycle: true, planExpiresAt: true, trialEndsAt: true } }),
      this.pricing(),
      this.prisma.subscriptionCharge.findMany({
        where: { clinicId: actor.clinicId, status: { in: ['PAID', 'REFUNDED'] } },
        orderBy: { paidAt: 'desc' },
        take: 24,
        select: {
          id: true,
          plan: true,
          cycle: true,
          status: true,
          paidCents: true,
          method: true,
          paidAt: true,
          periodStart: true,
          periodEnd: true,
          refundedCents: true,
          refundedAt: true,
          refundKind: true,
        },
      }),
      this.limits.usage(actor.clinicId),
      this.demo.isDemoClinic(actor.clinicId),
    ]);
    const plan = effectivePlan(clinic);
    const onTrial = plan !== 'FREE' && !!clinic.trialEndsAt && clinic.trialEndsAt > new Date() && clinic.planExpiresAt?.getTime() === clinic.trialEndsAt.getTime();
    return {
      plan,
      cycle: plan === 'FREE' ? null : clinic.planCycle,
      expiresAt: plan === 'FREE' ? null : clinic.planExpiresAt,
      expiredPlan: plan !== clinic.plan ? clinic.plan : null,
      available: !!this.settings.get('PLATFORM_MP_ACCESS_TOKEN'),
      passFees: pricing.passFees,
      options: this.options(pricing),
      history: charges,
      trialEndsAt: onTrial ? clinic.trialEndsAt : null,
      // O teste grátis acabou e a clínica não assinou: a tela convida a assinar (uma vez).
      trialEnded: plan === 'FREE' && charges.length === 0 && !!clinic.trialEndsAt && clinic.trialEndsAt <= new Date() ? clinic.trialEndsAt : null,
      demo,
      usage,
      planLimits: { FREE: limitsFor('FREE', pricing), PROFESSIONAL: limitsFor('PROFESSIONAL', pricing), CLINIC: limitsFor('CLINIC', pricing) },
    };
  }

  /** Clínica escolheu plano, ciclo e forma de pagamento: abre a página do Mercado Pago. */
  async checkout(actor: AuthUser, plan: PaidPlan, cycle: BillingCycle, method: 'PIX' | 'CARD'): Promise<{ url: string }> {
    if (await this.demo.isDemoClinic(actor.clinicId)) throw new ForbiddenException('A conta de demonstração não assina planos.');
    const token = this.settings.get('PLATFORM_MP_ACCESS_TOKEN');
    if (!token) throw new ServiceUnavailableException('A assinatura online ainda não está disponível. Fale com o suporte.');
    if (!PAID_PLANS.includes(plan)) throw new BadRequestException('Plano inválido');

    const option = this.options(await this.pricing()).find((o) => o.plan === plan && o.cycle === cycle)!;
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { name: true } });
    // Uma cobrança em aberto por vez: as anteriores deixam de valer.
    await this.prisma.subscriptionCharge.updateMany({ where: { clinicId: actor.clinicId, status: 'PENDING' }, data: { status: 'CANCELED' } });
    const charge = await this.prisma.subscriptionCharge.create({
      data: {
        clinicId: actor.clinicId,
        plan,
        cycle,
        baseCents: option.baseCents,
        pixCents: option.pixCents,
        cardCents: option.cardCents,
        createdById: actor.id,
        expiresAt: new Date(Date.now() + CHARGE_TTL_MS),
      },
    });

    const planName = plan === 'PROFESSIONAL' ? 'Profissional' : 'Clínica';
    try {
      const url = await createPreference(this.fetchFn, token, {
        title: `SensPsi - plano ${planName} ${cycle === 'ANNUAL' ? 'anual' : 'mensal'} (${clinic.name})`.slice(0, 250),
        amountCents: method === 'PIX' ? charge.pixCents : charge.cardCents,
        method,
        externalReference: charge.id,
        notificationUrl: `${this.config.get('PUBLIC_API_URL', { infer: true })}/public/billing/mercadopago`,
        backUrl: `${this.config.get('FRONTEND_URL', { infer: true })}/assinatura`,
        expiresAt: charge.expiresAt,
        statementDescriptor: 'SENSPSI',
      });
      await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'SUBSCRIPTION_CHECKOUT', entity: 'SubscriptionCharge', entityId: charge.id });
      return { url };
    } catch (error) {
      this.logger.warn(`Falha ao criar cobrança de assinatura: ${(error as Error).message}`);
      throw new ServiceUnavailableException('Não foi possível abrir o pagamento agora. Tente de novo em instantes.');
    }
  }

  /** Aviso do Mercado Pago da plataforma: confere o pagamento na API e ativa o plano. */
  async handleWebhook(type: string | undefined, dataId: string | undefined): Promise<void> {
    if (type && type !== 'payment') return;
    if (!dataId || !/^\d{1,30}$/.test(dataId)) return;
    const token = this.settings.get('PLATFORM_MP_ACCESS_TOKEN');
    if (!token) return;

    // Se a consulta falhar, o erro devolve 5xx e o Mercado Pago reenvia o aviso depois.
    const mp = await getPayment(this.fetchFn, token, dataId);
    if (!mp.external_reference || !/^[0-9a-f-]{36}$/i.test(mp.external_reference)) return;
    if (mp.status === 'refunded' || mp.status === 'charged_back') return this.revoke(mp, mp.status);
    if (mp.status !== 'approved') return;
    await this.activate(mp);
    // Reembolso parcial: o pagamento continua aprovado, então o plano fica; só registra e avisa.
    const refundedCents = Math.round((mp.transaction_amount_refunded ?? 0) * 100);
    if (refundedCents > 0) await this.partialRefund(mp, refundedCents);
  }

  private async activate(mp: MpPayment): Promise<void> {
    const charge = await this.prisma.subscriptionCharge.findUnique({ where: { id: mp.external_reference! }, include: { clinic: true } });
    if (!charge) return;

    const paidCents = Math.round(mp.transaction_amount * 100);
    const expected = CARD_TYPES.has(mp.payment_type_id) ? charge.cardCents : charge.pixCents;
    if (paidCents < Math.min(expected, charge.pixCents)) {
      this.logger.warn(`Assinatura ${mp.id} com valor menor que o cobrado (${paidCents} < ${expected}); plano não ativado`);
      return;
    }
    const feeCents = Math.round((mp.fee_details ?? []).reduce((sum, f) => sum + (f.amount ?? 0), 0) * 100);

    const period = await this.prisma.$transaction(async (tx) => {
      // Só o primeiro aviso ativa (o Mercado Pago pode repetir). Cobrança cancelada mas paga também vale:
      // o dinheiro entrou, então o plano é liberado.
      const clinic = await tx.clinic.findUniqueOrThrow({ where: { id: charge.clinicId }, select: { plan: true, planExpiresAt: true } });
      const { start, end } = nextPeriod(clinic, charge.plan, charge.cycle);
      const { count } = await tx.subscriptionCharge.updateMany({
        where: { id: charge.id, status: { in: ['PENDING', 'CANCELED'] } },
        data: {
          status: 'PAID',
          method: methodFrom(mp.payment_type_id),
          paidCents,
          feeCents,
          mpPaymentId: String(mp.id),
          paidAt: new Date(),
          periodStart: start,
          periodEnd: end,
        },
      });
      if (count === 0) return null;
      await tx.clinic.update({
        where: { id: charge.clinicId },
        data: { plan: charge.plan, planCycle: charge.cycle, planExpiresAt: end, planUpdatedAt: new Date() },
      });
      return { start, end };
    });
    if (!period) return;

    await this.audit.log({ clinicId: charge.clinicId, userId: null, action: 'SUBSCRIPTION_PAID', entity: 'SubscriptionCharge', entityId: charge.id });
    await this.prisma.platformAuditLog.create({
      data: {
        email: 'mercadopago',
        action: 'SUBSCRIPTION_PAID',
        target: charge.clinic.name.slice(0, 120),
        detail: `${charge.plan}/${charge.cycle} ${(paidCents / 100).toFixed(2)} até ${period.end.toISOString().slice(0, 10)}`,
      },
    });
  }

  /**
   * Devolução total ou contestação no cartão: a cobrança vira REFUNDED e a clínica perde o período que ela liberou.
   * Se a clínica já trocou de plano depois desse pagamento, o plano atual fica como está.
   */
  private async revoke(mp: MpPayment, kind: 'refunded' | 'charged_back'): Promise<void> {
    const charge = await this.prisma.subscriptionCharge.findUnique({ where: { mpPaymentId: String(mp.id) }, include: { clinic: { select: { name: true } } } });
    if (!charge || charge.status !== 'PAID') return;
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      // Só o primeiro aviso desfaz (o Mercado Pago pode repetir).
      const { count } = await tx.subscriptionCharge.updateMany({
        where: { id: charge.id, status: 'PAID' },
        data: { status: 'REFUNDED', refundedCents: charge.paidCents, refundedAt: now, refundKind: kind },
      });
      if (count === 0) return null;
      const clinic = await tx.clinic.findUniqueOrThrow({ where: { id: charge.clinicId }, select: { plan: true, planExpiresAt: true } });
      if (clinic.plan !== charge.plan || !clinic.planExpiresAt || !charge.periodStart || !charge.periodEnd) {
        return { changed: false, plan: clinic.plan, expiresAt: clinic.planExpiresAt };
      }
      // Tira só a duração paga por esta cobrança: renovações feitas depois continuam valendo.
      const end = new Date(clinic.planExpiresAt.getTime() - (charge.periodEnd.getTime() - charge.periodStart.getTime()));
      if (end <= now) {
        await tx.clinic.update({ where: { id: charge.clinicId }, data: { plan: 'FREE', planCycle: null, planExpiresAt: null, planUpdatedAt: now } });
        return { changed: true, plan: 'FREE' as const, expiresAt: null };
      }
      await tx.clinic.update({ where: { id: charge.clinicId }, data: { planExpiresAt: end, planUpdatedAt: now } });
      return { changed: true, plan: clinic.plan, expiresAt: end };
    });
    if (!result) return;

    const action = kind === 'charged_back' ? 'SUBSCRIPTION_CHARGEBACK' : 'SUBSCRIPTION_REFUNDED';
    const value = ((charge.paidCents ?? 0) / 100).toFixed(2);
    const planNow = result.plan === 'FREE' ? 'Gratuito' : `${result.plan} até ${result.expiresAt?.toISOString().slice(0, 10)}`;
    const detail = `${charge.plan}/${charge.cycle} ${value} · pagamento ${mp.id} · ${result.changed ? `plano agora: ${planNow}` : `plano atual não mudou (${planNow})`}`;
    this.logger.warn(`Assinatura ${charge.id}: ${kind} (${detail})`);
    await this.audit.log({ clinicId: charge.clinicId, userId: null, action, entity: 'SubscriptionCharge', entityId: charge.id });
    await this.prisma.platformAuditLog.create({ data: { email: 'mercadopago', action, target: charge.clinic.name.slice(0, 120), detail } });
    await this.alertAdmins(kind === 'charged_back' ? 'Contestação no cartão de uma assinatura' : 'Assinatura reembolsada', [
      `Clínica: ${charge.clinic.name}`,
      `Valor: R$ ${value.replace('.', ',')} (pagamento ${mp.id} no Mercado Pago)`,
      result.changed ? `O período pago foi retirado. Plano agora: ${planNow}.` : `O plano atual não foi alterado (${planNow}), porque a clínica já trocou de plano depois desse pagamento.`,
    ]);
  }

  /** Reembolso parcial: registra o valor devolvido (uma vez por valor) e avisa; o plano continua. */
  private async partialRefund(mp: MpPayment, refundedCents: number): Promise<void> {
    const charge = await this.prisma.subscriptionCharge.findUnique({ where: { mpPaymentId: String(mp.id) }, include: { clinic: { select: { name: true } } } });
    if (!charge || charge.status !== 'PAID' || (charge.refundedCents ?? 0) >= refundedCents) return;
    const { count } = await this.prisma.subscriptionCharge.updateMany({
      where: { id: charge.id, status: 'PAID', OR: [{ refundedCents: null }, { refundedCents: { lt: refundedCents } }] },
      data: { refundedCents, refundedAt: new Date(), refundKind: 'partial' },
    });
    if (count === 0) return;
    const value = (refundedCents / 100).toFixed(2);
    const detail = `${charge.plan}/${charge.cycle} devolvido ${value} de ${((charge.paidCents ?? 0) / 100).toFixed(2)} · pagamento ${mp.id} · plano mantido`;
    await this.prisma.platformAuditLog.create({ data: { email: 'mercadopago', action: 'SUBSCRIPTION_PARTIAL_REFUND', target: charge.clinic.name.slice(0, 120), detail } });
    await this.alertAdmins('Reembolso parcial de uma assinatura', [
      `Clínica: ${charge.clinic.name}`,
      `Devolvido: R$ ${value.replace('.', ',')} de R$ ${((charge.paidCents ?? 0) / 100).toFixed(2).replace('.', ',')} (pagamento ${mp.id})`,
      'O plano foi mantido. Se quiser encurtar o período, ajuste a clínica no painel.',
    ]);
  }

  private async alertAdmins(title: string, lines: string[]): Promise<void> {
    if (!this.email.enabled) return;
    for (const to of this.config.get('PLATFORM_ADMIN_EMAILS', { infer: true })) {
      await this.email.send(subscriptionRefundMessage(to, title, lines)).catch(() => undefined);
    }
  }
}
