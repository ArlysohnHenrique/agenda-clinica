-- AlterTable
ALTER TABLE "Clinic" ADD COLUMN     "trialEndsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PlatformPricing" ADD COLUMN     "clinicMaxProfessionals" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "freeDailyPaymentLinks" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "freeMaxPatients" INTEGER NOT NULL DEFAULT 8,
ADD COLUMN     "proMaxProfessionals" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "proMaxReceptionists" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "trialDays" INTEGER NOT NULL DEFAULT 7;


-- Transição: clínicas que já existem e estão no Gratuito ganham os 7 dias de teste do Profissional,
-- para os limites novos não travarem ninguém de surpresa.
UPDATE "Clinic"
SET "plan" = 'PROFESSIONAL',
    "planCycle" = NULL,
    "planExpiresAt" = CURRENT_TIMESTAMP + INTERVAL '7 days',
    "trialEndsAt" = CURRENT_TIMESTAMP + INTERVAL '7 days',
    "planUpdatedAt" = CURRENT_TIMESTAMP
WHERE "plan" = 'FREE';
