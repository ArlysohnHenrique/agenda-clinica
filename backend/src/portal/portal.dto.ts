import { IsDateString, Matches } from 'class-validator';

export class PortalSlotsQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data inválida' })
  date!: string;
}

export class PortalRescheduleDto {
  @IsDateString({}, { message: 'Horário inválido' })
  startsAt!: string;
}
