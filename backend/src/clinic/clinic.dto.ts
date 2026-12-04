import { IsBoolean, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';
import { OptionalText, Trim } from '../common/validation';

export const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/;

export class UpdateClinicDto {
  @IsOptional()
  @Trim()
  @IsString()
  @Length(2, 120)
  name?: string;

  /** Endereço da página pública de agendamento. Texto vazio remove. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() || null : value))
  @Matches(SLUG_REGEX, { message: 'Use de 3 a 60 letras minúsculas, números ou hífens (sem hífen no início ou no fim)' })
  slug?: string | null;

  @IsOptional()
  @IsBoolean()
  onlineBookingEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  remindersEnabled?: boolean;

  // Quais mensagens automáticas do WhatsApp a clínica manda.
  @IsOptional() @IsBoolean() waBooked?: boolean;
  @IsOptional() @IsBoolean() waReminder24h?: boolean;
  @IsOptional() @IsBoolean() waReminder2h?: boolean;
  @IsOptional() @IsBoolean() waCanceled?: boolean;
  @IsOptional() @IsBoolean() waBirthday?: boolean;
}

/** Valores e WhatsApp de um profissional no agendamento online. Valor vazio: a duração não é oferecida. */
export class UpdateBookingOptionsDto {
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'Valor inválido' })
  @Min(1, { message: 'Valor inválido' })
  @Max(10_000_000, { message: 'Valor alto demais' })
  price30Cents: number | null;

  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'Valor inválido' })
  @Min(1, { message: 'Valor inválido' })
  @Max(10_000_000, { message: 'Valor alto demais' })
  price60Cents: number | null;

  @OptionalText()
  @ValidateIf((_, v) => v !== null)
  @Matches(/^[0-9()+ -]{8,20}$/, { message: 'WhatsApp inválido' })
  whatsappPhone: string | null;

  @IsOptional()
  @IsBoolean({ message: 'Valor inválido' })
  needsApproval?: boolean;
}
