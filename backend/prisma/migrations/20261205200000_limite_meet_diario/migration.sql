-- Salas do Meet por dia no plano Gratuito (configurável no painel).
ALTER TABLE "PlatformPricing" ADD COLUMN     "freeDailyMeetings" INTEGER NOT NULL DEFAULT 4;
