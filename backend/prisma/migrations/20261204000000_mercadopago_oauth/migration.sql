-- AlterTable
ALTER TABLE "Clinic" ADD COLUMN     "mpOAuthStateExpiresAt" TIMESTAMP(3),
ADD COLUMN     "mpOAuthStateHash" VARCHAR(64),
ADD COLUMN     "mpOAuthStateUserId" UUID,
ADD COLUMN     "mpRefreshTokenEnc" TEXT,
ADD COLUMN     "mpTokenExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Clinic_mpOAuthStateHash_key" ON "Clinic"("mpOAuthStateHash");
