-- CreateEnum
CREATE TYPE "PatientReply" AS ENUM ('CONFIRMED', 'CANCELED', 'RESCHEDULE');

-- CreateEnum
CREATE TYPE "WaKind" AS ENUM ('BOOKED', 'REMINDER_24H', 'REMINDER_2H', 'CANCELED', 'RESCHEDULED', 'BIRTHDAY');

-- CreateEnum
CREATE TYPE "WaStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "patientRepliedAt" TIMESTAMP(3),
ADD COLUMN     "patientReply" "PatientReply";

-- AlterTable
ALTER TABLE "Clinic" ADD COLUMN     "waBirthday" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waBooked" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waCanceled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waReminder24h" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waReminder2h" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "waPrefs" JSONB;

-- CreateTable
CREATE TABLE "WhatsAppAuth" (
    "key" VARCHAR(255) NOT NULL,
    "valueEnc" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppAuth_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "WhatsAppMessage" (
    "id" UUID NOT NULL,
    "clinicId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "appointmentId" UUID,
    "kind" "WaKind" NOT NULL,
    "dedupeKey" VARCHAR(120) NOT NULL,
    "status" "WaStatus" NOT NULL DEFAULT 'PENDING',
    "jid" VARCHAR(80),
    "asksReply" BOOLEAN NOT NULL DEFAULT false,
    "error" VARCHAR(255),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_dedupeKey_key" ON "WhatsAppMessage"("dedupeKey");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_status_createdAt_idx" ON "WhatsAppMessage"("status", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_jid_sentAt_idx" ON "WhatsAppMessage"("jid", "sentAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_clinicId_createdAt_idx" ON "WhatsAppMessage"("clinicId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_appointmentId_idx" ON "WhatsAppMessage"("appointmentId");

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

