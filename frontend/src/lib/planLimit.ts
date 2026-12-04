import { toast } from 'sonner';
import type { ApiError } from './api';

/**
 * Erros de limite do plano (código PLAN_LIMIT vindo do servidor) abrem a janela de convite para assinar
 * em vez do aviso vermelho comum. Se a janela não estiver na tela (ex.: páginas públicas), o aviso comum aparece.
 */
export interface PlanLimitInfo {
  message: string;
  limit: string;
}

type Listener = (info: PlanLimitInfo) => void;
const listeners = new Set<Listener>();
let suppressed: { message: string; until: number } | null = null;

export function onPlanLimit(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Chamado pelo cliente HTTP. */
export function reportPlanLimit(error: ApiError): void {
  if (error.status !== 403 || error.details.code !== 'PLAN_LIMIT' || listeners.size === 0) return;
  // As telas mostram o erro com toast.error(error.message): esse aviso é trocado pela janela.
  suppressed = { message: error.message, until: Date.now() + 3000 };
  const info = { message: error.message, limit: String(error.details.limit ?? '') };
  listeners.forEach((l) => l(info));
}

const originalError = toast.error;
toast.error = ((message, data) => {
  if (suppressed && suppressed.message === message && Date.now() < suppressed.until) return '';
  return originalError(message, data);
}) as typeof toast.error;
