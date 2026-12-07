import type { BillingCycle, Plan, PlanLimits, PriceOption } from '@/features/platform/types';
import type { PaymentMethod } from '@/types';

export const billingKey = ['billing'] as const;

export interface BillingStatus {
  plan: Plan;
  cycle: BillingCycle | null;
  expiresAt: string | null;
  expiredPlan: Plan | null;
  available: boolean;
  passFees: boolean;
  options: PriceOption[];
  history: {
    id: string;
    plan: Plan;
    cycle: BillingCycle;
    /** REFUNDED = devolvido ao cliente (reembolso total ou contestação no cartão). */
    status: 'PAID' | 'REFUNDED';
    paidCents: number;
    method: PaymentMethod | null;
    paidAt: string;
    periodStart: string;
    periodEnd: string;
    refundedCents: number | null;
    refundedAt: string | null;
    /** refunded, charged_back ou partial */
    refundKind: string | null;
  }[];
  trialEndsAt: string | null;
  /** O teste grátis acabou sem assinatura (data do fim). */
  trialEnded: string | null;
  demo: boolean;
  usage: {
    limits: PlanLimits;
    patients: number;
    professionals: number;
    receptionists: number;
    paymentLinksLeftToday: number | null;
    meetingsLeftToday: number | null;
  };
  planLimits: Record<Plan, PlanLimits>;
}
