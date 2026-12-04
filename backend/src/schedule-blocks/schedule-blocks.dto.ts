import { IsDateString, IsOptional, IsString, IsUUID, Length, ValidateIf } from 'class-validator';

export class CreateScheduleBlockDto {
  /** Sem profissional (null): bloqueia a clínica toda (feriado, recesso). */
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4', { message: 'Profissional inválido' })
  professionalId?: string | null;

  @IsDateString({}, { message: 'Início inválido' })
  startsAt!: string;

  @IsDateString({}, { message: 'Fim inválido' })
  endsAt!: string;

  @IsString()
  @Length(2, 120, { message: 'Descreva o bloqueio (ex.: Férias, Feriado)' })
  reason!: string;
}

export class ListScheduleBlocksQuery {
  /** Mostra também os que já terminaram desde esta data. */
  @IsOptional()
  @IsDateString({}, { message: 'Data inválida' })
  from?: string;
}
