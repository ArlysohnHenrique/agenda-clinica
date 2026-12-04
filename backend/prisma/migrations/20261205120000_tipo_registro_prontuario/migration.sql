-- CreateEnum
CREATE TYPE "RecordKind" AS ENUM ('ANAMNESIS', 'EVOLUTION', 'REFERRAL', 'DOCUMENT', 'NOTE');

-- AlterTable
ALTER TABLE "ClinicalRecord" ADD COLUMN     "kind" "RecordKind" NOT NULL DEFAULT 'NOTE';

