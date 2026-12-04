import { FormKind } from '@prisma/client';
import { IsBoolean, IsEnum, IsObject, IsOptional } from 'class-validator';

export class CreateFormDto {
  @IsEnum(FormKind)
  kind!: FormKind;

  /** Mandar o link ao paciente pelo WhatsApp do sistema. */
  @IsOptional()
  @IsBoolean()
  sendWhatsApp?: boolean;
}

/** Respostas do paciente: { "q1": 2, "motivo": "texto" }. Conferidas contra o formulário no serviço. */
export class AnswerFormDto {
  @IsObject()
  answers!: Record<string, number | string>;
}
