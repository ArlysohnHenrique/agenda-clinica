-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailTokenExpiresAt" TIMESTAMP(3),
ADD COLUMN     "emailTokenHash" VARCHAR(64),
ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "User_emailTokenHash_key" ON "User"("emailTokenHash");

-- Contas que já existiam contam como confirmadas.
UPDATE "User" SET "emailVerifiedAt" = "createdAt";
