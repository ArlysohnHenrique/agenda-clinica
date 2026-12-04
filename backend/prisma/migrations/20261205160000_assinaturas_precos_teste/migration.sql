-- AlterTable
ALTER TABLE "Clinic" ADD COLUMN     "isTest" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PlatformPricing" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "proMonthlyCents" INTEGER NOT NULL DEFAULT 1990,
    "proAnnualCents" INTEGER NOT NULL DEFAULT 20000,
    "clinicMonthlyCents" INTEGER NOT NULL DEFAULT 8990,
    "clinicAnnualCents" INTEGER NOT NULL DEFAULT 99990,
    "passFees" BOOLEAN NOT NULL DEFAULT false,
    "pixFeeBps" INTEGER NOT NULL DEFAULT 99,
    "cardFeeBps" INTEGER NOT NULL DEFAULT 498,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformPricing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionCharge" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "plan" "Plan" NOT NULL,
    "cycle" "BillingCycle" NOT NULL,
    "baseCents" INTEGER NOT NULL,
    "pixCents" INTEGER NOT NULL,
    "cardCents" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "method" "PaymentMethod",
    "paidCents" INTEGER,
    "feeCents" INTEGER,
    "mpPaymentId" VARCHAR(40),
    "paidAt" TIMESTAMP(3),
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "createdById" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionCharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionCharge_mpPaymentId_key" ON "SubscriptionCharge"("mpPaymentId");

-- CreateIndex
CREATE INDEX "SubscriptionCharge_clinicId_createdAt_idx" ON "SubscriptionCharge"("clinicId", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionCharge_status_paidAt_idx" ON "SubscriptionCharge"("status", "paidAt");

-- AddForeignKey
ALTER TABLE "SubscriptionCharge" ADD CONSTRAINT "SubscriptionCharge_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Preços iniciais (podem ser mudados no painel da plataforma)
INSERT INTO "PlatformPricing" ("id", "updatedAt") VALUES (1, CURRENT_TIMESTAMP) ON CONFLICT ("id") DO NOTHING;
