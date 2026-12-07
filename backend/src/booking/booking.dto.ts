import { Equals, IsBoolean, IsDateString, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Validate } from 'class-validator';
import { Type } from 'class-transformer';
import { NormalizeEmail, OnlyDigits, Trim } from '../common/validation';
import { BirthDateConstraint, CpfConstraint } from '../patients/patients.dto';

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export class SlotsQuery {
  @IsUUID('4')
  professionalId: string;

  @Matches(YMD, { message: 'Data inválida' })
  date: string;

  /** Duração escolhida (30 ou 60 minutos), quando o profissional tem valores definidos. */
  @IsOptional()
  @Type(() => Number)
  @IsIn([30, 60], { message: 'Duração inválida' })
  minutes?: number;
}

export class CreateBookingDto {
  @IsUUID('4')
  professionalId: string;

  @IsDateString({ strict: true })
  startsAt: string;

  @IsOptional()
  @IsIn([30, 60], { message: 'Duração inválida' })
  minutes?: number;

  @Trim()
  @IsString()
  @Length(2, 120, { message: 'Informe seu nome completo' })
  name: string;

  /** Identifica o paciente no cadastro da clínica (sem mostrar nada do cadastro na página pública). */
  @OnlyDigits()
  @Validate(CpfConstraint)
  cpf: string;

  @OnlyDigits()
  @Length(10, 13, { message: 'Telefone inválido' })
  phone: string;

  /** AAAA-MM-DD, obrigatória: usada na mensagem de aniversário. */
  @Validate(BirthDateConstraint)
  birthDate: string;

  @IsOptional()
  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(254)
  email?: string | null;

  /** Consentimento obrigatório para tratar os dados (LGPD). */
  @Equals(true, { message: 'É preciso aceitar o uso dos seus dados para agendar' })
  consent: boolean;

  @IsOptional()
  @IsBoolean()
  whatsappOptIn?: boolean;

  /** Quer pagar agora (PIX ou cartão). Sem isso, o atendimento fica "A receber". */
  @IsOptional()
  @IsBoolean()
  payNow?: boolean;

  /** Campo invisível para pessoas. Se vier preenchido, é um robô. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}
