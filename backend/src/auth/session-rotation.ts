/**
 * Na renovação, a sessão antiga é marcada como "rotacionada" e uma nova é criada.
 * Durante alguns segundos a antiga ainda é aceita, para não derrubar requisições
 * que já estavam a caminho nem outra aba que renovou ao mesmo tempo.
 */
export const ROTATION_GRACE_MS = 30_000;

export function isWithinRotationGrace(rotatedAt: Date): boolean {
  return Date.now() - rotatedAt.getTime() < ROTATION_GRACE_MS;
}
