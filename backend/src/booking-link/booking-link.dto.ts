import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID, ValidateIf } from 'class-validator';

/** Máximo de pacientes por envio (as mensagens saem aos poucos pela fila). */
export const MAX_BOOKING_LINK_PATIENTS = 100;

export class SendBookingLinkDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos um paciente' })
  @ArrayMaxSize(MAX_BOOKING_LINK_PATIENTS, { message: `Escolha no máximo ${MAX_BOOKING_LINK_PATIENTS} pacientes por vez` })
  @IsUUID('4', { each: true, message: 'Paciente inválido' })
  patientIds!: string[];

  /** Com profissional, o link já abre com ele escolhido; sem (null), o paciente escolhe. */
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4', { message: 'Profissional inválido' })
  professionalId?: string | null;
}
