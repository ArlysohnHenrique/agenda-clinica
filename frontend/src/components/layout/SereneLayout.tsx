import { clsx } from 'clsx';
import { ChevronDown, LogOut, Menu, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/ui/misc';
import { PlanNotices } from '@/features/billing/PlanNotices';
import { ROLE_LABEL } from '@/lib/format';
import type { NavItem, NavSection } from './nav';

/** Grupos que ficam direto na barra; os de gestão viram um menu "Gestão"; conta e plataforma vão para o menu do avatar. */
const DIRECT = new Set(['Visão geral', 'Atendimento']);
const ACCOUNT = new Set(['Conta', 'Plataforma']);

/** Moldura do tema Sereno: menu no topo, sem barra lateral. */
export function SereneLayout({ sections }: { sections: NavSection[] }) {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMobileOpen(false), [pathname]);
  if (!user) return null;

  const direct = sections.filter((s) => DIRECT.has(s.title)).flatMap((s) => s.items);
  const management = sections.filter((s) => !DIRECT.has(s.title) && !ACCOUNT.has(s.title)).flatMap((s) => s.items);
  const account = sections.filter((s) => ACCOUNT.has(s.title)).flatMap((s) => s.items);
  const managementActive = management.some((item) => pathname.startsWith(item.to));

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-600 font-title text-white">
              {user.clinic.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="truncate font-title text-lg text-slate-800">{user.clinic.name}</span>
          </div>

          <nav className="ml-6 hidden items-center gap-1 lg:flex" aria-label="Menu principal">
            {direct.map((item) => (
              <Pill key={item.to} item={item} />
            ))}
            {management.length === 1 && <Pill item={management[0]} />}
            {management.length > 1 && (
              <Dropdown
                label={
                  <span
                    className={clsx(
                      'flex items-center gap-1 rounded-full px-4 py-2 text-sm font-medium',
                      managementActive ? 'bg-sage-600 text-white' : 'text-slate-600 hover:bg-slate-100',
                    )}
                  >
                    Gestão <ChevronDown className="size-4" />
                  </span>
                }
              >
                {management.map((item) => (
                  <MenuLink key={item.to} item={item} />
                ))}
              </Dropdown>
            )}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <div className="hidden lg:block">
              <Dropdown align="right" label={<Avatar name={user.name} color={user.color} />} ariaLabel="Menu da conta">
                <div className="border-b border-slate-100 px-3 pb-2 pt-1">
                  <p className="truncate text-sm font-medium text-slate-800">{user.name}</p>
                  <p className="text-xs text-slate-500">{ROLE_LABEL[user.role]}</p>
                </div>
                {account.map((item) => (
                  <MenuLink key={item.to} item={item} />
                ))}
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"
                >
                  <LogOut className="size-4" /> Sair
                </button>
              </Dropdown>
            </div>
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              className="rounded-full p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
            >
              {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        {/* Celular: o menu abre logo abaixo da barra, em grupos. */}
        {mobileOpen && (
          <div className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-slate-100 px-4 pb-4 lg:hidden">
            {sections.map((section) => (
              <div key={section.title} className="mt-3">
                <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{section.title}</p>
                {section.items.map((item) => (
                  <MenuLink key={item.to} item={item} />
                ))}
              </div>
            ))}
            <button
              type="button"
              onClick={() => void logout()}
              className="mt-3 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="size-4" /> Sair
            </button>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10">
        <PlanNotices />
        <Outlet />
      </main>
    </div>
  );
}

function Pill({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) =>
        clsx(
          'rounded-full px-4 py-2 text-sm font-medium transition-colors',
          isActive ? 'bg-sage-600 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
        )
      }
    >
      {item.short ?? item.label}
    </NavLink>
  );
}

function MenuLink({ item }: { item: NavItem }) {
  const { icon: Icon } = item;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) =>
        clsx('flex items-center gap-3 rounded-xl px-3 py-2 text-sm', isActive ? 'bg-sage-50 font-medium text-sage-700' : 'text-slate-600 hover:bg-slate-100')
      }
    >
      <Icon className="size-4 shrink-0" /> {item.label}
    </NavLink>
  );
}

/** Menu suspenso simples: fecha ao clicar fora, ao escolher um item ou com Esc. */
function Dropdown({ label, children, align = 'left', ariaLabel }: { label: ReactNode; children: ReactNode; align?: 'left' | 'right'; ariaLabel?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={ariaLabel} className="rounded-full">
        {label}
      </button>
      {open && (
        <div
          onClick={() => setOpen(false)}
          className={clsx(
            'absolute top-full z-40 mt-2 w-60 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}
