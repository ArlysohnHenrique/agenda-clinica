-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "googleEventId" VARCHAR(255),
ADD COLUMN     "meetingUrl" VARCHAR(500);

-- AlterTable
ALTER TABLE "User" DROP COLUMN "meetingUrl",
ADD COLUMN     "googleConnectedAt" TIMESTAMP(3),
ADD COLUMN     "googleEmail" VARCHAR(254),
ADD COLUMN     "googleOAuthStateExpiresAt" TIMESTAMP(3),
ADD COLUMN     "googleOAuthStateHash" VARCHAR(64),
ADD COLUMN     "googleRefreshTokenEnc" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_googleOAuthStateHash_key" ON "User"("googleOAuthStateHash");
