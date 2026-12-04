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
  ValidatorConstraintInterface,
} from 'class-validator';
import { isValidCpf, NormalizeEmail, OnlyDigits, OptionalText, Trim } from '../common/validation';

@ValidatorConstraint({ name: 'cpf' })
export class CpfConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isValidCpf(value);
  }
  defaultMessage(): string {
    return 'CPF inválido';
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
