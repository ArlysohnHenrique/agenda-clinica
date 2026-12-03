-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "seriesId" UUID;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE INDEX "Appointment_seriesId_idx" ON "Appointment"("seriesId");

