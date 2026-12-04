import type { AvailabilityItem } from '@/types';

/** Intervalo em minutos do dia [início, fim). */
export type MinuteRange = [number, number];

/**
 * Junta os horários de vários profissionais (visão "Todos": fica indisponível só quando ninguém atende).
 * Devolve null quando não há o que marcar: ainda carregando, ou algum profissional sem horários
 * cadastrados (sem cadastro, a agenda dele fica toda livre, como antes).
 */
export function combineAvailability(lists: (AvailabilityItem[] | undefined)[]): AvailabilityItem[] | null {
  if (lists.length === 0 || lists.some((list) => !list || list.length === 0)) return null;
  return lists.flat() as AvailabilityItem[];
}

/** Trechos do dia (entre `from` e `to`, em minutos) em que ninguém atende. */
export function unavailableRanges(windows: AvailabilityItem[] | null, weekday: number, from: number, to: number): MinuteRange[] {
  if (!windows) return [];
  const open = windows
    .filter((w) => w.weekday === weekday)
    .map((w): MinuteRange => [Math.max(from, w.startMinute), Math.min(to, w.endMinute)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);

  const closed: MinuteRange[] = [];
  let cursor = from;
  for (const [start, end] of open) {
    if (start > cursor) closed.push([cursor, start]);
    cursor = Math.max(cursor, end);
  }
  if (cursor < to) closed.push([cursor, to]);
  return closed;
}

/** O atendimento cabe inteiro num dos horários de atendimento? (null = sem horários: não avisa) */
export function isWithinAvailability(windows: AvailabilityItem[] | null, weekday: number, startMinute: number, endMinute: number): boolean {
  if (!windows) return true;
  return windows.some((w) => w.weekday === weekday && w.startMinute <= startMinute && w.endMinute >= endMinute);
}
