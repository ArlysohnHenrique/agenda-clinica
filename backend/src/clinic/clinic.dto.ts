import { IsBoolean, IsOptional, IsString, Length, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { Trim } from '../common/validation';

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
}
