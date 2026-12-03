import { describe, expect, it } from '@jest/globals';
import { validateWindows } from './windows';

const w = (weekday: number, start: number, end: number, slot = 50) => ({ weekday, startMinute: start, endMinute: end, slotMinutes: slot });

describe('validação de horários de atendimento', () => {
  it('aceita faixas que se encostam', () => {
    expect(() => validateWindows([w(1, 480, 720), w(1, 720, 900)])).not.toThrow();
  });
  it('recusa faixas sobrepostas no mesmo dia', () => {
    expect(() => validateWindows([w(1, 480, 720), w(1, 700, 900)])).toThrow();
  });
  it('aceita a mesma faixa em dias diferentes', () => {
    expect(() => validateWindows([w(1, 480, 720), w(2, 480, 720)])).not.toThrow();
  });
  it('recusa faixa menor que um atendimento', () => {
    expect(() => validateWindows([w(1, 480, 500, 50)])).toThrow();
  });
});
