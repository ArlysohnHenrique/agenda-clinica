import { weekdayOf, zonedToUtc } from '../common/timezone';

export interface AvailabilityWindow {
  weekday: number;
  startMinute: number;
  endMinute: number;
  slotMinutes: number;
}

export interface Interval {
  start: Date;
  end: Date;
}

export interface SlotQuery {
  ymd: string;
  timeZone: string;
  availability: AvailabilityWindow[];
  busy: Interval[];
  now: Date;
  /** Antecedência mínima para marcar online (ex.: 120 = só a partir de 2h no futuro). */
  minLeadMinutes: number;
  /**
   * Duração escolhida pelo paciente (30 ou 60). Os inícios andam de 30 em 30 minutos dentro de cada faixa.
   * Sem duração, cada faixa usa a própria duração (slotMinutes) como antes.
   */
  durationMinutes?: number;
}

/** De quanto em quanto tempo começam os horários quando o paciente escolhe a duração. */
export const DURATION_STEP_MINUTES = 30;

/** Horários livres de um profissional num dia, como instantes UTC em ordem crescente. */
export function computeSlots(query: SlotQuery): Interval[] {
  const weekday = weekdayOf(query.ymd);
  const earliest = query.now.getTime() + query.minLeadMinutes * 60_000;
  const seen = new Set<number>();
  const slots: Interval[] = [];

  for (const window of query.availability.filter((w) => w.weekday === weekday)) {
    const duration = query.durationMinutes ?? window.slotMinutes;
    const step = query.durationMinutes ? DURATION_STEP_MINUTES : window.slotMinutes;
    for (let minute = window.startMinute; minute + duration <= window.endMinute; minute += step) {
      const start = zonedToUtc(query.ymd, minute, query.timeZone);
      const end = new Date(start.getTime() + duration * 60_000);
      if (start.getTime() < earliest || seen.has(start.getTime())) continue;
      if (query.busy.some((b) => b.start < end && b.end > start)) continue;
      seen.add(start.getTime());
      slots.push({ start, end });
    }
  }
  return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
}
