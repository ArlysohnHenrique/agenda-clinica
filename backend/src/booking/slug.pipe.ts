import { NotFoundException, PipeTransform } from '@nestjs/common';
import { SLUG_REGEX } from '../clinic/clinic.dto';

/** Recusa cedo endereços com formato inválido (evita consultas inúteis ao banco). */
export class SlugPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !SLUG_REGEX.test(value)) throw new NotFoundException('Página de agendamento não encontrada');
    return value;
  }
}
