import { describe, expect, it } from 'vitest';
import type { AvailabilityItem } from '@/types';
import { combineAvailability, isWithinAvailability, unavailableRanges } from './availability';

const w = (weekday: number, start: number, end: number): AvailabilityItem => ({ weekday, startMinute: start * 60, endMinute: end * 60, slotMinutes: 50 });
const helena = [w(1, 8, 12), w(1, 14, 18)];

describe('horários fora do atendimento', () => {
  it('marca antes, entre e depois dos horários do dia', () => {
    expect(unavailableRanges(helena, 1, 7 * 60, 21 * 60)).toEqual([
      [7 * 60, 8 * 60],
      [12 * 60, 14 * 60],
      [18 * 60, 21 * 60],
    ]);
  });

  it('dia sem atendimento fica todo indisponível', () => {
    expect(unavailableRanges(helena, 0, 7 * 60, 21 * 60)).toEqual([[7 * 60, 21 * 60]]);
  });

  it('sem horários cadastrados não marca nada', () => {
    expect(unavailableRanges(null, 1, 7 * 60, 21 * 60)).toEqual([]);
    expect(combineAvailability([helena, []])).toBeNull();
    expect(combineAvailability([helena, undefined])).toBeNull();
  });

  it('com vários profissionais, só fica indisponível quando ninguém atende', () => {
    const rafael = [w(1, 11, 16)];
    const all = combineAvailability([helena, rafael]);
    expect(unavailableRanges(all, 1, 7 * 60, 21 * 60)).toEqual([
      [7 * 60, 8 * 60],
      [18 * 60, 21 * 60],
    ]);
  });

  it('avisa quando o atendimento sai do horário', () => {
    expect(isWithinAvailability(helena, 1, 9 * 60, 9 * 60 + 50)).toBe(true);
    expect(isWithinAvailability(helena, 1, 11 * 60 + 30, 12 * 60 + 20)).toBe(false);
    expect(isWithinAvailability(helena, 6, 9 * 60, 10 * 60)).toBe(false);
    expect(isWithinAvailability(null, 6, 9 * 60, 10 * 60)).toBe(true);
  });
});
