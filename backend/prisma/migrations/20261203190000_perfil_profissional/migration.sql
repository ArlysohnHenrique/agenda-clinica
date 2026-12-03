-- AlterTable
ALTER TABLE "User" ADD COLUMN     "councilNumber" VARCHAR(30),
ADD COLUMN     "councilState" VARCHAR(2),
ADD COLUMN     "councilType" VARCHAR(20),
ADD COLUMN     "docAddress" VARCHAR(255),
ADD COLUMN     "docCity" VARCHAR(80),
ADD COLUMN     "docName" VARCHAR(120),
ADD COLUMN     "docPhone" VARCHAR(20),
ADD COLUMN     "logoData" BYTEA,
ADD COLUMN     "logoMime" VARCHAR(20),
ADD COLUMN     "rqe" VARCHAR(30),
ADD COLUMN     "signatureData" BYTEA,
ADD COLUMN     "signatureMime" VARCHAR(20);

