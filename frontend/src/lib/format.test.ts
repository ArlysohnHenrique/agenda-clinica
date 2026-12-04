import { describe, expect, it } from 'vitest';
import { centsToInput, formatCpf, formatPhone, minutesToTime, parseMoney, timeToMinutes } from './format';

describe('dinheiro', () => {
  it('converte texto digitado em centavos', () => {
    expect(parseMoney('150')).toBe(15000);
    expect(parseMoney('150,5')).toBe(15050);
    expect(parseMoney('R$ 1.234,56')).toBe(123456);
    expect(parseMoney('')).toBeNull();
  });

  it('marca como inválido o que não é valor', () => {
    expect(Number.isNaN(parseMoney('abc'))).toBe(true);
    expect(Number.isNaN(parseMoney('150.5'))).toBe(true);
    expect(Number.isNaN(parseMoney('1,234'))).toBe(true);
  });

  it('prepara centavos para edição', () => {
    expect(centsToInput(15050)).toBe('150,50');
    expect(centsToInput(null)).toBe('');
  });
});

describe('formatos brasileiros', () => {
  it('formata CPF e telefones', () => {
    expect(formatCpf('52998224725')).toBe('529.982.247-25');
    expect(formatPhone('11987654321')).toBe('(11) 98765-4321');
    expect(formatPhone('1133334444')).toBe('(11) 3333-4444');
    expect(formatPhone(null)).toBe('—');
  });

  it('converte horários', () => {
    expect(minutesToTime(510)).toBe('08:30');
    expect(timeToMinutes('18:05')).toBe(1085);
  });
});

describe('especialidades', () => {
  it('separa por vírgula, ponto e vírgula ou linha, sem vazios nem repetidas', async () => {
    const { parseSpecialties, specialtiesError } = await import('./format');
    expect(parseSpecialties(' TCC, Ansiedade;  ;Casais\nTCC ')).toEqual(['TCC', 'Ansiedade', 'Casais']);
    expect(specialtiesError('a,b')).toBeNull();
    expect(specialtiesError(Array.from({ length: 11 }, (_, i) => `x${i}`).join(','))).toContain('10');
    expect(specialtiesError('x'.repeat(61))).toContain('60');
  });
});
