import { describe, expect, it } from 'vitest';
import type { Appointment } from '@/types';
import { layoutDay, splitFreedSlots } from './layout';

const appt = (id: string, start: string, end: string) =>
  ({ id, startsAt: `2026-12-03T${start}:00.000Z`, endsAt: `2026-12-03T${end}:00.000Z` }) as Appointment;

describe('posicionamento na agenda', () => {
  it('coloca lado a lado os atendimentos que se sobrepõem', () => {
    const result = layoutDay([appt('a', '09:00', '10:00'), appt('b', '09:30', '10:30'), appt('c', '10:00', '11:00'), appt('d', '12:00', '12:30')]);
    expect(result.map((r) => `${r.appointment.id}:${r.lane}/${r.lanes}`)).toEqual(['a:0/2', 'b:1/2', 'c:0/2', 'd:0/1']);
  });

  it('canceladas saem da agenda; faltas liberam o horário e somem quando outra sessão é marcada por cima', () => {
    const canceled = { ...appt('x', '09:00', '10:00'), status: 'CANCELED' } as Appointment;
    const noShow = { ...appt('y', '14:00', '15:00'), status: 'NO_SHOW' } as Appointment;
    const booked = { ...appt('z', '09:00', '10:00'), status: 'SCHEDULED' } as Appointment;
    expect(splitFreedSlots([canceled, noShow])).toEqual({ active: [], freed: [noShow] });
    expect(splitFreedSlots([canceled, noShow, booked])).toEqual({ active: [booked], freed: [noShow] });
  });
});
