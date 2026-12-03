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
