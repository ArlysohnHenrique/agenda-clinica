import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';
import { NormalizeEmail, PASSWORD_MESSAGE, PASSWORD_REGEX, Trim } from '../common/validation';

export class LoginDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(254)
  email: string;

  @IsString()
  @Length(1, 128)
  password: string;
}

export class RegisterDto {
  @Trim()
  @IsString()
  @Length(2, 120, { message: 'Nome da clínica deve ter de 2 a 120 caracteres' })
  clinicName: string;

  @Trim()
  @IsString()
  @Length(2, 120, { message: 'Seu nome deve ter de 2 a 120 caracteres' })
  name: string;

  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(254)
  email: string;

  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_MESSAGE })
  password: string;
}

/** Token do link de confirmação do cadastro. */
export class VerifyEmailDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'Link de confirmação inválido' })
  token: string;
}

export class ForgotPasswordDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(254)
  email: string;
}

/** Token do link de redefinição de senha + a senha nova. */
export class ResetPasswordDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'Link de redefinição inválido' })
  token: string;

  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_MESSAGE })
  password: string;
}

export class ResendVerificationDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(254)
  email: string;
}
