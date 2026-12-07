-- Reembolso e contestação das assinaturas avisados pelo Mercado Pago
ALTER TYPE "PaymentStatus" ADD VALUE 'REFUNDED';

ALTER TABLE "SubscriptionCharge"
  ADD COLUMN "refundedCents" INTEGER,
  ADD COLUMN "refundedAt" TIMESTAMP(3),
  ADD COLUMN "refundKind" VARCHAR(20);
