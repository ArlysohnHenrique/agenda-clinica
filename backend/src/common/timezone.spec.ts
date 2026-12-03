import { describe, expect, it } from '@jest/globals';
import { addDaysYmd, isValidTimeZone, weekdayOf, zonedParts, zonedToUtc } from './timezone';

describe('fuso horário', () => {
  it('converte horário de São Paulo (UTC−3) para UTC', () => {
    expect(zonedToUtc('2026-12-03', 9 * 60, 'America/Sao_Paulo').toISOString()).toBe('2026-12-03T12:00:00.000Z');
  });

  it('respeita horário de verão', () => {
    expect(zonedToUtc('2026-07-01', 9 * 60, 'Europe/Lisbon').toISOString()).toBe('2026-07-01T08:00:00.000Z');
    expect(zonedToUtc('2026-01-15', 9 * 60, 'Europe/Lisbon').toISOString()).toBe('2026-01-15T09:00:00.000Z');
  });

  it('lê dia, dia da semana e minuto no fuso da clínica', () => {
    expect(zonedParts(new Date('2026-12-04T01:30:00Z'), 'America/Sao_Paulo')).toEqual({ ymd: '2026-12-03', weekday: 4, minuteOfDay: 22 * 60 + 30 });
  });

  it('calcula dia da semana e soma dias atravessando mês e ano', () => {
    expect(weekdayOf('2026-12-03')).toBe(4);
    expect(addDaysYmd('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysYmd('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('valida nomes de fuso', () => {
    expect(isValidTimeZone('America/Sao_Paulo')).toBe(true);
    expect(isValidTimeZone('Marte/Olympus')).toBe(false);
  });
});
