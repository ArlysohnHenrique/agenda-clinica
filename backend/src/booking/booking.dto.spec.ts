import { describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { isValidBirthDate } from '../patients/patients.dto';
import { CreateBookingDto } from './booking.dto';

describe('data de nascimento', () => {
  const today = new Date('2026-12-07T12:00:00Z');

  it('aceita datas reais até hoje', () => {
    expect(isValidBirthDate('1990-05-20', today)).toBe(true);
    expect(isValidBirthDate('2000-02-29', today)).toBe(true);
    expect(isValidBirthDate('2026-12-07', today)).toBe(true);
  });

  it('recusa formato errado, data inexistente, futura ou de mais de 120 anos', () => {
    for (const value of [undefined, null, '', '20/05/1990', '1990-5-20', '2001-02-29', '1990-13-01', '2026-12-08', '1900-01-01', 19900520]) {
      expect(isValidBirthDate(value, today)).toBe(false);
    }
  });

  it('é obrigatória no agendamento online', () => {
    const errors = (birthDate?: string) =>
      validateSync(plainToInstance(CreateBookingDto, { birthDate })).filter((e) => e.property === 'birthDate');
    expect(errors(undefined)).toHaveLength(1);
    expect(errors('2999-01-01')).toHaveLength(1);
    expect(errors('1990-05-20')).toHaveLength(0);
  });
});
