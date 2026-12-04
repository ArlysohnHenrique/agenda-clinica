import { EntryType, PaymentMethod } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { OptionalText, Trim } from '../common/validation';

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export class CreateEntryDto {
  @IsEnum(EntryType)
  type: EntryType;

  /** Valor em centavos (R$ 150,00 = 15000). */
  @IsInt()
  @Min(1, { message: 'Informe um valor maior que zero' })
  @Max(100_000_000, { message: 'O valor máximo é R$ 1.000.000,00' })
  amountCents: number;

  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @Trim()
  @IsString()
  @Length(1, 60, { message: 'Informe a categoria' })
  category: string;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @Matches(YMD, { message: 'Data inválida' })
  date: string;

  @IsOptional()
  @IsUUID('4')
  patientId?: string;

  @IsOptional()
  @IsUUID('4')
  appointmentId?: string;

  @IsOptional()
  @IsUUID('4')
  professionalId?: string;
}

/** Edição de um lançamento: o tipo e o vínculo com paciente/atendimento não mudam. */
export class UpdateEntryDto {
  @IsOptional()
  @IsInt()
  @Min(1, { message: 'Informe um valor maior que zero' })
  @Max(100_000_000, { message: 'O valor máximo é R$ 1.000.000,00' })
  amountCents?: number;

  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @IsOptional()
  @Trim()
  @IsString()
  @Length(1, 60, { message: 'Informe a categoria' })
  category?: string;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @IsOptional()
  @Matches(YMD, { message: 'Data inválida' })
  date?: string;

  /** Profissional do recebimento (null = nenhum). Só vale para entradas sem atendimento vinculado. */
  @IsOptional()
  @IsUUID('4')
  professionalId?: string | null;
}

export class ListEntriesQuery {
  @Matches(YMD)
  from: string;

  @Matches(YMD)
  to: string;

  @IsOptional()
  @IsEnum(EntryType)
  type?: EntryType;

  @IsOptional()
  @IsUUID('4')
  patientId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  includeCanceled = false;
}

export class SummaryQuery {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Mês inválido (use AAAA-MM)' })
  month: string;
}
