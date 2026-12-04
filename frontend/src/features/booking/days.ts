/** Hoje (AAAA-MM-DD) no fuso da clínica. */
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Datas AAAA-MM-DD são exibidas em UTC para não mudarem de dia por causa do fuso do visitante. */
export function dayLabel(ymd: string) {
  const date = new Date(`${ymd}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { ...o, timeZone: 'UTC' }).format(date);
  return { weekday: f({ weekday: 'short' }).replace('.', ''), day: f({ day: 'numeric' }), month: f({ month: 'short' }).replace('.', '') };
}
