import { BillingCycle, Plan, PlatformPricing } from '@prisma/client';

export const PAID_PLANS = ['PROFESSIONAL', 'CLINIC'] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];

/** Preço base (sem taxa) de um plano pago num ciclo. */
export function basePrice(pricing: PlatformPricing, plan: PaidPlan, cycle: BillingCycle): number {
  if (plan === 'PROFESSIONAL') return cycle === 'ANNUAL' ? pricing.proAnnualCents : pricing.proMonthlyCents;
  return cycle === 'ANNUAL' ? pricing.clinicAnnualCents : pricing.clinicMonthlyCents;
}

/** Plano que vale agora: plano pago vencido volta a ser o Gratuito. */
export function effectivePlan(clinic: { plan: Plan; planExpiresAt: Date | null }, now = new Date()): Plan {
  if (clinic.plan !== 'FREE' && clinic.planExpiresAt && clinic.planExpiresAt <= now) return 'FREE';
  return clinic.plan;
}

/**
 * Período liberado por um pagamento. Renovação do mesmo plano ainda válido: soma ao fim do período atual
 * (pagar antes não faz perder dias). Plano novo ou vencido: começa agora.
 */
export function nextPeriod(
  clinic: { plan: Plan; planExpiresAt: Date | null },
  plan: Plan,
  cycle: BillingCycle,
  now = new Date(),
): { start: Date; end: Date } {
  const renewing = clinic.plan === plan && !!clinic.planExpiresAt && clinic.planExpiresAt > now;
  const start = renewing ? clinic.planExpiresAt! : now;
  const end = new Date(start);
  const months = cycle === 'ANNUAL' ? 12 : 1;
  const day = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth() + months);
  // 31/01 + 1 mês: fica no último dia de fevereiro, não em março.
  if (end.getUTCDate() !== day) end.setUTCDate(0);
  return { start, end };
}

/** O que o plano permite. null = sem limite. */
export interface PlanLimits {
  plan: Plan;
  maxPatients: number | null;
  maxProfessionals: number | null;
  maxReceptionists: number | null;
  dailyPaymentLinks: number | null;
  dailyMeetings: number | null;
  reminders: boolean;
}

export function limitsFor(plan: Plan, pricing: PlatformPricing): PlanLimits {
  if (plan === 'CLINIC') {
    return { plan, maxPatients: null, maxProfessionals: pricing.clinicMaxProfessionals, maxReceptionists: null, dailyPaymentLinks: null, dailyMeetings: null, reminders: true };
  }
  if (plan === 'PROFESSIONAL') {
    return {
      plan,
      maxPatients: null,
      maxProfessionals: pricing.proMaxProfessionals,
      maxReceptionists: pricing.proMaxReceptionists,
      dailyPaymentLinks: null,
      dailyMeetings: null,
      reminders: true,
    };
  }
  // Gratuito: 1 profissional, sem recepção, sem lembretes por WhatsApp.
  return {
    plan,
    maxPatients: pricing.freeMaxPatients,
    maxProfessionals: 1,
    maxReceptionists: 0,
    dailyPaymentLinks: pricing.freeDailyPaymentLinks,
    dailyMeetings: pricing.freeDailyMeetings,
    reminders: false,
  };
}

export const UNLIMITED: Omit<PlanLimits, 'plan'> = {
  maxPatients: null,
  maxProfessionals: null,
  maxReceptionists: null,
  dailyPaymentLinks: null,
  dailyMeetings: null,
  reminders: true,
};
