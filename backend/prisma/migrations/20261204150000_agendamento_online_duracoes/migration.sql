-- O valor único passa a ser o de 1 hora (mantém o que já foi preenchido); novo valor de 30 minutos.
ALTER TABLE "User" RENAME COLUMN "bookingPriceCents" TO "bookingPrice60Cents";
ALTER TABLE "User" ADD COLUMN "bookingPrice30Cents" INTEGER;
