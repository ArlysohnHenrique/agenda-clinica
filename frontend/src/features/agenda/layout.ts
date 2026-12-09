import type { Appointment } from '@/types';

export interface PositionedAppointment {
  appointment: Appointment;
  lane: number;
  lanes: number;
}

/**
 * Distribui atendimentos que se sobrepõem lado a lado (ex.: dois profissionais no mesmo horário).
 * Agrupa em "blocos" de eventos encadeados e, dentro de cada bloco, coloca cada evento
 * na primeira coluna livre.
 */
export function layoutDay(appointments: Appointment[]): PositionedAppointment[] {
  const sorted = [...appointments].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.endsAt.localeCompare(b.endsAt));
  const result: PositionedAppointment[] = [];

  let cluster: PositionedAppointment[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    const lanes = laneEnds.length;
    cluster.forEach((item) => result.push({ ...item, lanes }));
    cluster = [];
    laneEnds = [];
  };

  for (const appointment of sorted) {
    const start = new Date(appointment.startsAt).getTime();
    const end = new Date(appointment.endsAt).getTime();

    if (start >= clusterEnd) {
      flush();
      clusterEnd = end;
    } else {
      clusterEnd = Math.max(clusterEnd, end);
    }

    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    cluster.push({ appointment, lane, lanes: 0 });
  }
  flush();
  return result;
}

/** Canceladas e faltas não ocupam o horário: a sessão nova pode ser marcada por cima. */
export const isFreedSlot = (appointment: Appointment) => appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW';

/**
 * Separa as sessões que ocupam o horário das canceladas/faltas. Canceladas não aparecem na agenda
 * (continuam na ficha do paciente); faltas viram uma faixa estreita e somem quando outra sessão é
 * marcada no mesmo horário.
 */
export function splitFreedSlots(appointments: Appointment[]): { active: Appointment[]; freed: Appointment[] } {
  const active = appointments.filter((a) => !isFreedSlot(a));
  const freed = appointments.filter(
    (a) => a.status === 'NO_SHOW' && !active.some((b) => b.startsAt < a.endsAt && b.endsAt > a.startsAt),
  );
  return { active, freed };
}
