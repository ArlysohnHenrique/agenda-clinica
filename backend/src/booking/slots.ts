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
}

/** Horários livres de um profissional num dia, como instantes UTC em ordem crescente. */
export function computeSlots(query: SlotQuery): Interval[] {
  const weekday = weekdayOf(query.ymd);
  const earliest = query.now.getTime() + query.minLeadMinutes * 60_000;
  const seen = new Set<number>();
  const slots: Interval[] = [];

  for (const window of query.availability.filter((w) => w.weekday === weekday)) {
    for (let minute = window.startMinute; minute + window.slotMinutes <= window.endMinute; minute += window.slotMinutes) {
      const start = zonedToUtc(query.ymd, minute, query.timeZone);
      const end = new Date(start.getTime() + window.slotMinutes * 60_000);
      if (start.getTime() < earliest || seen.has(start.getTime())) continue;
      if (query.busy.some((b) => b.start < end && b.end > start)) continue;
      seen.add(start.getTime());
      slots.push({ start, end });
    }
  }
  return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
}
