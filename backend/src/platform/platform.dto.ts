import { BillingCycle, Plan, WaStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDate, IsEnum, IsInt, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class TotpCodeDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'O código tem 6 números' })
  code!: string;
}

export class BackupDownloadDto extends TotpCodeDto {
  /** Senha que protege o arquivo. Sem ela, o backup não pode ser restaurado. */
  @IsString()
  @MinLength(12, { message: 'A senha do backup precisa ter pelo menos 12 caracteres' })
  @MaxLength(200)
  password!: string;
}

/** Senha dos backups automáticos (conectar o Drive ou trocar a senha). */
export class DrivePasswordDto extends BackupDownloadDto {}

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


/** Fila do WhatsApp no painel: filtros e a página seguinte (id da última mensagem mostrada). */
export class WaMessagesQuery {
  @IsOptional()
  @IsEnum(WaStatus)
  status?: WaStatus;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  cursor?: string;
}

export class SetTestDto {
  @IsBoolean()
  isTest!: boolean;
}

/** Preços em centavos (de R$ 1,00 a R$ 100.000,00) e taxas em centésimos de % (0 a 20%). */
export class UpdatePricingDto {
  @IsInt() @Min(100) @Max(10_000_000) proMonthlyCents!: number;
  @IsInt() @Min(100) @Max(10_000_000) proAnnualCents!: number;
  @IsInt() @Min(100) @Max(10_000_000) clinicMonthlyCents!: number;
  @IsInt() @Min(100) @Max(10_000_000) clinicAnnualCents!: number;
  @IsBoolean() passFees!: boolean;
  @IsInt() @Min(0) @Max(2000) pixFeeBps!: number;
  @IsInt() @Min(0) @Max(2000) cardFeeBps!: number;
  @IsInt() @Min(1) @Max(100_000) freeMaxPatients!: number;
  @IsInt() @Min(0) @Max(1000) freeDailyPaymentLinks!: number;
  @IsInt() @Min(0) @Max(1000) freeDailyMeetings!: number;
  @IsInt() @Min(1) @Max(1000) proMaxProfessionals!: number;
  @IsInt() @Min(0) @Max(1000) proMaxReceptionists!: number;
  @IsInt() @Min(1) @Max(1000) clinicMaxProfessionals!: number;
  @IsInt() @Min(0) @Max(365) trialDays!: number;
}

/** Texto de uma mensagem automática do WhatsApp (até 3 versões; o sistema sorteia uma a cada envio). */
export class UpdateWaTemplateDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(1000, { each: true })
  variants!: string[];
}
