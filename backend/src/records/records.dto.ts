import { RecordKind } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Trim } from '../common/validation';

export class CreateRecordDto {
  @Trim()
  @IsString()
  @Length(1, 20000, { message: 'O registro deve ter de 1 a 20.000 caracteres' })
  content: string;

  @IsOptional()
  @IsUUID('4')
  appointmentId?: string;

  /** Anamnese, evolução da sessão, encaminhamento/encerramento, documento emitido ou outro registro. */
  @IsOptional()
  @IsEnum(RecordKind, { message: 'Tipo de registro inválido' })
  kind?: RecordKind;
}
