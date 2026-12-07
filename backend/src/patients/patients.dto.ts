import { PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidatorConstraint,
  ValidateNested,
  ValidatorConstraintInterface,
} from 'class-validator';
import { isValidCpf, NormalizeEmail, OnlyDigits, OptionalText, Trim } from '../common/validation';

/** true = sempre manda, false = nunca manda; sem a chave = segue a clínica. */
export class WaPrefsDto {
  @IsOptional() @IsBoolean() booked?: boolean;
  @IsOptional() @IsBoolean() reminder24h?: boolean;
  @IsOptional() @IsBoolean() reminder2h?: boolean;
  @IsOptional() @IsBoolean() canceled?: boolean;
  @IsOptional() @IsBoolean() birthday?: boolean;
}

@ValidatorConstraint({ name: 'cpf' })
export class CpfConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isValidCpf(value);
  }
  defaultMessage(): string {
    return 'CPF inválido';
  }
}

/** Data de nascimento AAAA-MM-DD que existe no calendário, não está no futuro e é de no máximo 120 anos atrás. */
export function isValidBirthDate(value: unknown, today = new Date()): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return false;
  const todayYmd = today.toISOString().slice(0, 10);
  return value <= todayYmd && y >= today.getUTCFullYear() - 120;
}

@ValidatorConstraint({ name: 'birthDate' })
export class BirthDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isValidBirthDate(value);
  }
  defaultMessage(): string {
    return 'Informe uma data de nascimento válida';
  }
}

export class CreatePatientDto {
  @Trim()
  @IsString()
  @Length(2, 120, { message: 'Nome deve ter de 2 a 120 caracteres' })
  name: string;

  @IsOptional()
  @OnlyDigits()
  @Validate(CpfConstraint)
  cpf?: string | null;

  @IsOptional()
  @OptionalText()
  @IsDateString({ strict: true }, { message: 'Data de nascimento inválida' })
  birthDate?: string | null;

  @IsOptional()
  @OnlyDigits()
  @Length(10, 13, { message: 'Telefone inválido' })
  phone?: string | null;

  @IsOptional()
  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  /** LGPD: o paciente autorizou o tratamento dos dados (true registra a data; false remove). */
  @IsOptional()
  @IsBoolean()
  consent?: boolean;

  /** O paciente autorizou receber lembretes por WhatsApp. */
  @IsOptional()
  @IsBoolean()
  whatsappOptIn?: boolean;

  /** Exceções às mensagens automáticas da clínica (ausente = segue o padrão da clínica). null volta tudo ao padrão. */
  @IsOptional()
  @ValidateNested()
  @Type(() => WaPrefsDto)
  waPrefs?: WaPrefsDto | null;
}

export class UpdatePatientDto extends PartialType(CreatePatientDto) {}

export class ListPatientsQuery {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize = 20;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  archived = false;
}
