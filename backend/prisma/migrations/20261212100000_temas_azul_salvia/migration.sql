-- Temas novos: quem usava o Clássico fica no Azul Clínico; quem usava o Sereno fica no Sálvia.
ALTER TYPE "UiTheme" RENAME VALUE 'CLASSIC' TO 'BLUE';
ALTER TYPE "UiTheme" RENAME VALUE 'SERENE' TO 'SAGE';
ALTER TABLE "User" ALTER COLUMN "theme" SET DEFAULT 'BLUE';
