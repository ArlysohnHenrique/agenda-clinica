-- CreateEnum
CREATE TYPE "BillingMode" AS ENUM ('PER_SESSION', 'MONTHLY', 'PACKAGE');

-- CreateEnum
CREATE TYPE "PaymentKind" AS ENUM ('SESSION', 'MONTHLY', 'PACKAGE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WaKind" ADD VALUE 'MONTHLY_CHARGE';
ALTER TYPE "WaKind" ADD VALUE 'PACKAGE_CHARGE';

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "packageId" UUID;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "billingDay" INTEGER,
ADD COLUMN     "billingMode" "BillingMode" NOT NULL DEFAULT 'PER_SESSION',
ADD COLUMN     "sessionPriceCents" INTEGER;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "kind" "PaymentKind" NOT NULL DEFAULT 'SESSION',
ADD COLUMN     "packageId" UUID,
ADD COLUMN     "patientId" UUID,
ADD COLUMN     "period" VARCHAR(7),
ADD COLUMN     "professionalId" UUID,
ALTER COLUMN "appointmentId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PaymentItem" (
    "paymentId" UUID NOT NULL,
    "appointmentId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,

    CONSTRAINT "PaymentItem_pkey" PRIMARY KEY ("paymentId","appointmentId")
);

-- CreateTable
CREATE TABLE "SessionPackage" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "professionalId" UUID NOT NULL,
    "sessions" INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "autoRenew" BOOLEAN NOT NULL DEFAULT true,
    "paidAt" TIMESTAMP(3),
    "renewedAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionPackage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentItem_appointmentId_idx" ON "PaymentItem"("appointmentId");

-- CreateIndex
CREATE INDEX "SessionPackage_patientId_createdAt_idx" ON "SessionPackage"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "SessionPackage_clinicId_canceledAt_idx" ON "SessionPackage"("clinicId", "canceledAt");

-- CreateIndex
CREATE INDEX "Appointment_packageId_idx" ON "Appointment"("packageId");

-- CreateIndex
CREATE INDEX "Payment_patientId_kind_period_idx" ON "Payment"("patientId", "kind", "period");

-- CreateIndex
CREATE INDEX "Payment_packageId_idx" ON "Payment"("packageId");

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "SessionPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "SessionPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentItem" ADD CONSTRAINT "PaymentItem_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentItem" ADD CONSTRAINT "PaymentItem_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Cobranças que já existiam: paciente e profissional vêm do atendimento.
UPDATE "Payment" p SET "patientId" = a."patientId", "professionalId" = a."professionalId"
FROM "Appointment" a WHERE a.id = p."appointmentId";
