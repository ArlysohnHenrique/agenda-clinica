import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateWaitlistEntryDto {
  @IsUUID('4', { message: 'Paciente inválido' })
  patientId!: string;

  @IsUUID('4', { message: 'Profissional inválido' })
  professionalId!: string;

  /** Preferências combinadas com o paciente ("manhãs", "só online"...). */
  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'Observação muito longa (máximo de 300 caracteres)' })
  notes?: string;
}
