-- Aparência escolhida por cada usuário (Clássico ou Sereno).
-- CreateEnum
CREATE TYPE "UiTheme" AS ENUM ('CLASSIC', 'SERENE');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "theme" "UiTheme" NOT NULL DEFAULT 'CLASSIC';

