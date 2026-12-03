-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "videoCall" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "meetingUrl" VARCHAR(500);
