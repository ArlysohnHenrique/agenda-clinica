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
      className="m-auto w-full max-w-lg overflow-hidden rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm"
    >
      {open && decoration}
      {open && (
        <div className="relative p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
              {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Fechar">
              <X className="size-5" />
            </button>
          </div>
          {children}
        </div>
      )}
      {/* Avisos visíveis por cima do modal (ver AppToaster). */}
      {open && <AppToaster />}
    </dialog>
  );
}
