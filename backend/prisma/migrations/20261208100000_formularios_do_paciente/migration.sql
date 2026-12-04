-- CreateEnum
CREATE TYPE "FormKind" AS ENUM ('ANAMNESIS', 'PHQ9', 'GAD7');

-- CreateEnum
CREATE TYPE "FormStatus" AS ENUM ('PENDING', 'ANSWERED', 'CANCELED');

-- AlterEnum
ALTER TYPE "RecordKind" ADD VALUE 'ASSESSMENT';

-- AlterEnum
ALTER TYPE "WaKind" ADD VALUE 'FORM_LINK';

-- AlterTable
ALTER TABLE "WhatsAppMessage" ADD COLUMN     "formRequestId" UUID;

-- CreateTable
CREATE TABLE "FormRequest" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "professionalId" UUID NOT NULL,
    "kind" "FormKind" NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "status" "FormStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "answeredAt" TIMESTAMP(3),
    "resultEnc" TEXT,
    "recordId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FormRequest_token_key" ON "FormRequest"("token");

-- CreateIndex
CREATE INDEX "FormRequest_patientId_professionalId_createdAt_idx" ON "FormRequest"("patientId", "professionalId", "createdAt");

-- AddForeignKey
ALTER TABLE "FormRequest" ADD CONSTRAINT "FormRequest_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormRequest" ADD CONSTRAINT "FormRequest_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormRequest" ADD CONSTRAINT "FormRequest_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

