import { PartialType } from '@nestjs/mapped-types';
import { AppointmentStatus, PaymentMethod } from '@prisma/client';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { OptionalText } from '../common/validation';

export class CreateAppointmentDto {
  @IsUUID('4')
  patientId: string;

  @IsUUID('4')
  professionalId: string;

  @IsDateString({ strict: true }, { message: 'Início inválido' })
  startsAt: string;

  @IsDateString({ strict: true }, { message: 'Fim inválido' })
  endsAt: string;

  @IsOptional()
  @OptionalText()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  /** Valor do atendimento em centavos (ex.: R$ 150,00 = 15000). */
  @IsOptional()
  @IsInt()
  @Min(0, { message: 'O valor não pode ser negativo' })
  @Max(100_000_000, { message: 'O valor máximo é R$ 1.000.000,00' })
  priceCents?: number | null;

  /** Forma de pagamento combinada (sugerida ao registrar o recebimento). */
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod | null;

  /** Atendimento por videochamada (o link enviado é o do profissional). */
  @IsOptional()
  @IsBoolean()
  videoCall?: boolean;
}

export const REPEAT_FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const;
export type RepeatFrequency = (typeof REPEAT_FREQUENCIES)[number];

/** Marcação com "Repetir": o primeiro horário mais as repetições, ligados pelo mesmo seriesId. */
export class CreateAppointmentSeriesDto extends CreateAppointmentDto {
  @IsIn(REPEAT_FREQUENCIES, { message: 'Frequência inválida' })
  frequency: RepeatFrequency;

  /** Total de atendimentos, contando o primeiro. */
  @IsInt({ message: 'Informe quantas vezes repetir' })
  @Min(2, { message: 'Repita pelo menos 2 vezes' })
  @Max(52, { message: 'O máximo é 52 atendimentos por vez' })
  count: number;

  /** Marca só os horários livres e pula os que já estão ocupados. */
  @IsOptional()
  @IsBoolean()
  skipConflicts?: boolean;
}

export class UpdateAppointmentDto extends PartialType(CreateAppointmentDto) {
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;
}

export class ListAppointmentsQuery {
  @IsDateString({ strict: true })
  from: string;

  @IsDateString({ strict: true })
  to: string;

  @IsOptional()
  @IsUUID('4')
  professionalId?: string;
}

/** Resumo da tela Início. Sem período: desde sempre. */
export class AppointmentsSummaryQuery {
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;
}
