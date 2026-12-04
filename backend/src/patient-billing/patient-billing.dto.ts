import { BillingMode, PaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsUUID, Max, Min, ValidateIf } from 'class-validator';

const MAX_CENTS = 10_000_000; // R$ 100.000,00

export class UpdatePatientBillingDto {
  /** Valor da sessão deste paciente (preenche o agendamento). null apaga. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_CENTS)
  sessionPriceCents?: number | null;

  @IsOptional()
  @IsEnum(BillingMode)
  billingMode?: BillingMode;

  /** Dia da mensalidade (1 a 28, para existir em todo mês). */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(28)
  billingDay?: number | null;
}

export class CreatePackageDto {
  @IsUUID('4')
  professionalId!: string;

  @IsInt()
  @Min(1)
  @Max(52)
  sessions!: number;

  @IsInt()
  @Min(100)
  @Max(MAX_CENTS)
  priceCents!: number;

  @IsOptional()
  @IsBoolean()
  autoRenew?: boolean;

  /** Gerar a cobrança e mandar ao paciente pelo WhatsApp do sistema. */
  @IsOptional()
  @IsBoolean()
  sendCharge?: boolean;
}

export class RegisterChargeDto {
  @IsIn(Object.values(PaymentMethod))
  method!: PaymentMethod;
}

export class ListChargesQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number;
}
