import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { AppToaster } from './AppToaster';

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  /** Enfeite por trás do conteúdo (ex.: comemoração). */
  decoration?: ReactNode;
}

/** Modal acessível baseado no <dialog> nativo (foco, Esc e fundo tratados pelo navegador). */
export function Modal({ open, title, description, onClose, children, decoration }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm"
    >
      {open && decoration}
      {open && (
        // Em telas baixas o título fica fixo e só o conteúdo rola (a barra aparece apenas se precisar).
        <div className="relative flex max-h-[calc(100dvh-2rem)] flex-col p-6">
          <div className="mb-5 flex shrink-0 items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
              {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Fechar">
              <X className="size-5" />
            </button>
          </div>
          <div className="-mx-6 -mb-6 min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6">{children}</div>
        </div>
      )}
      {/* Avisos visíveis por cima do modal (ver AppToaster). */}
      {open && <AppToaster />}
    </dialog>
  );
}
