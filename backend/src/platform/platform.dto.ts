import { BillingCycle, Plan } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

export class TotpCodeDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'O código tem 6 números' })
  code!: string;
}

export class UpdatePlanDto {
  @IsEnum(Plan)
  plan!: Plan;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsEnum(BillingCycle)
  cycle?: BillingCycle | null;

  /** Sem data: o plano vale até alguém mudar. */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Type(() => Date)
  @IsDate()
  expiresAt?: Date | null;
}

export class UpdateSettingsDto {
  /** Chave → novo valor; null volta à variável do Railway. */
  @IsObject()
  values!: Record<string, string | null>;
}

export class ClinicsQuery {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsEnum(Plan)
  plan?: Plan;
}

