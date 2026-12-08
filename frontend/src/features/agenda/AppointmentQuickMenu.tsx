import { clsx } from 'clsx';
import { MoreHorizontal, Pencil } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Spinner } from '@/components/ui/Spinner';
import type { Appointment } from '@/types';
import { useAppointmentActions } from './appointmentActions';

const MENU_WIDTH = 264;

interface Props {
  appointment: Appointment;
  onOpen: () => void;
  onRegister: () => void;
  className?: string;
}

/** Botão "⋯" de cada horário na agenda: abre as ações rápidas sem abrir o agendamento. */
export function AppointmentQuickMenu({ appointment, onOpen, onRegister, className }: Props) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Ações rápidas de ${appointment.patient.name}`}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        title="Ações rápidas"
        onClick={(event) => {
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          setAnchor((current) => (current ? null : rect));
        }}
        className={clsx(
          'grid size-6 place-items-center rounded-md bg-white/80 text-slate-600 shadow-sm ring-1 ring-slate-200 transition hover:bg-white hover:text-slate-900',
          className,
        )}
      >
        <MoreHorizontal className="size-4" />
      </button>
      {anchor &&
        createPortal(
          <QuickMenu
            appointment={appointment}
            anchor={anchor}
            triggerRef={triggerRef}
            onClose={() => setAnchor(null)}
            onOpen={() => {
              setAnchor(null);
              onOpen();
            }}
            onRegister={() => {
              setAnchor(null);
              onRegister();
            }}
          />,
          document.body,
        )}
    </>
  );
}

function QuickMenu({
  appointment,
  anchor,
  triggerRef,
  onClose,
  onOpen,
  onRegister,
}: {
  appointment: Appointment;
  anchor: DOMRect;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onOpen: () => void;
  onRegister: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const groups = useAppointmentActions(appointment, {
    onRegister,
    onNavigate: onClose,
    withStatus: true,
  });
  const [position, setPosition] = useState({
    top: anchor.bottom + 4,
    left: anchor.right - MENU_WIDTH,
  });

  // Cabe na tela: abre para cima se faltar espaço embaixo, e nunca passa das bordas.
  useLayoutEffect(() => {
    const height = menuRef.current?.offsetHeight ?? 0;
    const below = anchor.bottom + 4;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, anchor.top - height - 4) : below;
    const left = Math.min(Math.max(8, anchor.right - MENU_WIDTH), window.innerWidth - MENU_WIDTH - 8);
    setPosition({ top, left });
  }, [anchor, groups.length]);

  // Fecha com Esc, clique fora, rolagem ou mudança de tamanho da janela.
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    const onScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose, triggerRef]);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Ações de ${appointment.patient.name}`}
      className="fixed z-50 max-h-[min(32rem,calc(100vh-16px))] overflow-y-auto rounded-xl bg-white py-1.5 text-sm shadow-xl ring-1 ring-slate-200"
      style={{ top: position.top, left: position.left, width: MENU_WIDTH }}
      onClick={(event) => event.stopPropagation()}
    >
      <p className="truncate px-3 pb-1.5 pt-1 text-xs font-semibold text-slate-900">{appointment.patient.name}</p>
      <MenuItem icon={Pencil} label="Abrir agendamento" onClick={onOpen} />
      {groups.map((group) => (
        <div key={group.key} className="mt-1 border-t border-slate-100 pt-1">
          <p className="px-3 pb-0.5 pt-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
            {group.title}
            {/* Uma vez só, no título: por que entrar/enviar/copiar ainda não clicam. */}
            {group.actions.find((a) => a.disabled)?.hint && (
              <span className="ml-1 font-normal normal-case tracking-normal">· {group.actions.find((a) => a.disabled)?.hint}</span>
            )}
          </p>
          {group.actions.map((action) => (
            <MenuItem
              key={action.key}
              icon={action.icon}
              label={action.label}
              hint={action.disabled ? action.hint : undefined}
              disabled={action.disabled}
              loading={action.loading}
              onClick={action.onClick}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function MenuItem({
  icon: Icon,
  label,
  hint,
  disabled,
  loading,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  hint?: string;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled || loading}
      title={hint}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50 focus:bg-slate-50 focus:outline-none disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
    >
      {loading ? <Spinner className="size-4" /> : <Icon className="size-4 shrink-0" />}
      <span className="min-w-0 flex-1">
        {label}
      </span>
    </button>
  );
}
