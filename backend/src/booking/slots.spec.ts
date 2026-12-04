import { describe, expect, it } from '@jest/globals';
import { computeSlots } from './slots';

const base = {
  ymd: '2026-12-03', // quinta-feira
  timeZone: 'America/Sao_Paulo',
  availability: [
    { weekday: 4, startMinute: 8 * 60, endMinute: 12 * 60, slotMinutes: 50 },
    { weekday: 4, startMinute: 14 * 60, endMinute: 16 * 60, slotMinutes: 60 },
  ],
  busy: [] as { start: Date; end: Date }[],
  now: new Date('2026-12-01T00:00:00Z'),
  minLeadMinutes: 120,
};
const times = (slots: { start: Date }[]) => slots.map((s) => s.start.toISOString().slice(11, 16));

describe('horários livres para agendamento online', () => {
  it('divide as faixas em horários que cabem inteiros', () => {
    // 08:00, 08:50, 09:40, 10:30 (11:20 não cabe até 12:00) e 14:00, 15:00 — em UTC (+3h)
    expect(times(computeSlots(base))).toEqual(['11:00', '11:50', '12:40', '13:30', '17:00', '18:00']);
  });

  it('não oferece horários ocupados nem os que encostam por sobreposição', () => {
    const busy = [{ start: new Date('2026-12-03T12:00:00Z'), end: new Date('2026-12-03T12:50:00Z') }];
    expect(times(computeSlots({ ...base, busy }))).toEqual(['11:00', '13:30', '17:00', '18:00']);
  });

  it('respeita a antecedência mínima', () => {
    const now = new Date('2026-12-03T10:30:00Z'); // 07:30 local, antecedência de 2h → a partir de 09:30 local
    expect(times(computeSlots({ ...base, now }))[0]).toBe('12:40');
  });

  it('com a duração escolhida, oferece inícios de 30 em 30 minutos que cabem inteiros', () => {
    // 1 hora: 08:00 até 11:00 (de 30 em 30) e 14:00, 14:30, 15:00 — em UTC (+3h)
    expect(times(computeSlots({ ...base, durationMinutes: 60 }))).toEqual(['11:00', '11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '17:00', '17:30', '18:00']);
    // 30 minutos: o último início da tarde é 15:30
    const half = computeSlots({ ...base, durationMinutes: 30 });
    expect(times(half).slice(-4)).toEqual(['17:00', '17:30', '18:00', '18:30']);
    expect(half.every((s) => s.end.getTime() - s.start.getTime() === 30 * 60_000)).toBe(true);
  });

  it('com a duração escolhida, não oferece início que esbarra num horário ocupado', () => {
    const busy = [{ start: new Date('2026-12-03T12:00:00Z'), end: new Date('2026-12-03T12:50:00Z') }];
    // 1 hora: 08:30 (até 09:30) esbarra no ocupado das 09:00 às 09:50; 10:00 fica livre
    const slots = times(computeSlots({ ...base, durationMinutes: 60, busy })).filter((t) => t < '15:00');
    expect(slots).toEqual(['11:00', '13:00', '13:30', '14:00']);
  });

  it('não oferece nada em dia sem expediente', () => {
    expect(computeSlots({ ...base, ymd: '2026-12-06' })).toEqual([]);
  });
});
