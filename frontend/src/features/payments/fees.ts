/** Valor cobrado para a clínica receber `baseCents` depois da taxa (mesma conta do servidor). */
export function grossUp(baseCents: number, feeBps: number): number {
  if (feeBps <= 0) return baseCents;
  return Math.ceil((baseCents * 10_000) / (10_000 - feeBps));
}
