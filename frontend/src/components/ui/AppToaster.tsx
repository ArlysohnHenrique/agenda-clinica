import { Toaster } from 'sonner';

/**
 * Área dos avisos (toasts). Fica uma na página e outra dentro de cada modal aberto:
 * o <dialog> aberto com showModal() fica numa camada acima de tudo, e os avisos da
 * página ficariam escondidos atrás dele. As duas mostram os mesmos avisos.
 */
export function AppToaster() {
  return <Toaster position="top-right" richColors closeButton />;
}
