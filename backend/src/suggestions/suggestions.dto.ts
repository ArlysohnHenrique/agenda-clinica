import { SuggestionStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateIf } from 'class-validator';

export const SUGGESTION_CATEGORIES = ['AGENDA', 'PATIENTS', 'RECORDS', 'FINANCE', 'ONLINE', 'OTHER'] as const;
export type SuggestionCategory = (typeof SUGGESTION_CATEGORIES)[number];

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateSuggestionDto {
  @Transform(trim)
  @IsString()
  @Length(5, 120, { message: 'Dê um título de 5 a 120 letras' })
  title!: string;

  @Transform(trim)
  @IsString()
  @Length(10, 2000, { message: 'Descreva a sugestão (de 10 a 2000 letras)' })
  description!: string;

  @IsIn(SUGGESTION_CATEGORIES, { message: 'Categoria inválida' })
  category!: SuggestionCategory;
}

export class UpdateSuggestionDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(5, 120, { message: 'Dê um título de 5 a 120 letras' })
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(10, 2000, { message: 'A descrição deve ter de 10 a 2000 letras' })
  description?: string;

  @IsOptional()
  @IsIn(SUGGESTION_CATEGORIES, { message: 'Categoria inválida' })
  category?: SuggestionCategory;

  /** MERGED só pela rota de juntar. */
  @IsOptional()
  @IsIn(Object.values(SuggestionStatus).filter((s) => s !== SuggestionStatus.MERGED), { message: 'Situação inválida' })
  status?: SuggestionStatus;

  /** Vazio ou null apaga. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(40, { message: 'Previsão com no máximo 40 letras' })
  eta?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(1000, { message: 'Resposta com no máximo 1000 letras' })
  reply?: string | null;
}

export class MergeSuggestionDto {
  @IsUUID('4', { message: 'Sugestão de destino inválida' })
  targetId!: string;
}
