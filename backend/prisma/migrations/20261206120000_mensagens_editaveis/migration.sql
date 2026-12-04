-- AlterEnum
ALTER TYPE "WaKind" ADD VALUE 'PAYMENT';

-- AlterTable
ALTER TABLE "WhatsAppMessage" ADD COLUMN     "paymentId" UUID;

-- CreateTable
CREATE TABLE "WhatsAppTemplate" (
    "key" VARCHAR(40) NOT NULL,
    "variants" TEXT[],
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("key")
);

