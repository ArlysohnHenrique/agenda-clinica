import { Role } from '@prisma/client';
import { IsBoolean, IsEmail, IsEnum, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { NormalizeEmail, OptionalText, PASSWORD_MESSAGE, PASSWORD_REGEX, Trim } from '../common/validation';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

export class CreateUserDto {
  @Trim()
  @IsString()
  @Length(2, 120)
  name: string;

  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(254)
  email: string;

  @IsEnum(Role)
  role: Role;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(120)
  specialty?: string | null;

  @IsOptional()
  @Matches(HEX_COLOR, { message: 'Cor inválida' })
  color?: string;

  /** Senha provisória definida pelo administrador. */
  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_MESSAGE })
  password: string;
}

export class UpdateUserDto {
  @IsOptional()
  @Trim()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(120)
  specialty?: string | null;

  @IsOptional()
  @Matches(HEX_COLOR, { message: 'Cor inválida' })
  color?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ChangePasswordDto {
  @IsString()
  @Length(1, 128)
  currentPassword: string;

  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_MESSAGE })
  newPassword: string;
}

/** Dados profissionais impressos nos documentos. Texto vazio apaga o campo. */
export class UpdateProfessionalProfileDto {
  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(120)
  docName?: string | null;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(120)
  specialty?: string | null;

  /** Sigla do conselho: CRM, CRP, CRO, CREFITO, CRN, CRFa... */
  @IsOptional()
  @OptionalText()
  @Matches(/^[A-Za-zÀ-ú -]{2,20}$/, { message: 'Conselho inválido (use a sigla, ex.: CRM, CRP)' })
  councilType?: string | null;

  @IsOptional()
  @OptionalText()
  @Matches(/^[0-9A-Za-z./ -]{1,30}$/, { message: 'Número do registro inválido' })
  councilNumber?: string | null;

  @IsOptional()
  @OptionalText()
  @IsIn(UFS, { message: 'UF inválida' })
  councilState?: string | null;

  @IsOptional()
  @OptionalText()
  @Matches(/^[0-9A-Za-z./ -]{1,30}$/, { message: 'RQE inválido' })
  rqe?: string | null;

  @IsOptional()
  @OptionalText()
  @Matches(/^[0-9()+ -]{8,20}$/, { message: 'Telefone inválido' })
  docPhone?: string | null;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(255)
  docAddress?: string | null;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(80)
  docCity?: string | null;
}

export class UploadImageDto {
  /** Imagem como data URL (data:image/png;base64,...). */
  @IsString()
  @MaxLength(700_000, { message: 'Imagem grande demais (máximo de 500 KB)' })
  dataUrl: string;
}
