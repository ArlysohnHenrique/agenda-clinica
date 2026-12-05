import { clsx } from 'clsx';
import { LogOut, Menu, Search, Stethoscope, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/ui/misc';
import { PlanNotices } from '@/features/billing/PlanNotices';
import { ROLE_LABEL } from '@/lib/format';
import { NAV, type NavItem } from './nav';

export function AppLayout() {
  const { user, logout, hasRole } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const theme = user?.theme === 'SAGE' ? 'salvia' : 'azul';
  // O tema vale só dentro do sistema: páginas públicas e documentos impressos ficam no visual padrão.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [theme]);
  if (!user) return null;

  const visible = (item: NavItem) => (!item.roles || hasRole(...item.roles)) && (!item.platform || user.platformAdmin);
  // Grupo sem nenhum item liberado para o papel do usuário não aparece.
  const sections = NAV.map((section) => ({ ...section, items: section.items.filter(visible) })).filter((section) => section.items.length > 0);
  const close = () => setMobileOpen(false);

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 pb-5 pt-6">
        <div className="side-logo grid size-10 shrink-0 place-items-center rounded-xl text-white">
          <Stethoscope className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="side-strong truncate text-[14.5px] font-bold tracking-tight">{user.clinic.name}</p>
          <p className="side-muted text-xs">Gestão do consultório</p>
        </div>
      </div>

      <PatientSearch onDone={close} />

      <nav className="flex-1 space-y-5 px-3 pb-2" aria-label="Menu principal">
        {sections.map((section) => (
          <div key={section.title}>
            <p className="side-muted px-3 pb-1.5 text-[10.5px] font-bold uppercase tracking-[0.09em]">{section.title}</p>
            <div className="space-y-0.5">
              {section.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  onClick={close}
                  className={({ isActive }) => clsx('side-item flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium', isActive && 'active')}
                >
                  <Icon className="size-[18px] shrink-0" />
                  <span className="truncate">{label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="side-user m-3 flex items-center gap-3 rounded-xl p-2.5">
        <Avatar name={user.name} color={user.color} />
        <div className="min-w-0 flex-1">
          <p className="side-strong truncate text-[13px] font-semibold">{user.name}</p>
          <p className="side-muted text-xs">{ROLE_LABEL[user.role]}</p>
        </div>
        <button type="button" onClick={() => void logout()} className="side-item rounded-lg p-2" aria-label="Sair" title="Sair">
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Menu fixo no desktop */}
      <aside className="side fixed inset-y-0 left-0 hidden w-64 overflow-y-auto lg:block">{sidebar}</aside>

      {/* Menu deslizante no celular */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={close} aria-hidden />
          <aside className="side absolute inset-y-0 left-0 w-72 overflow-y-auto shadow-xl">
            <button type="button" className="side-muted absolute right-3 top-3 rounded-lg p-2" onClick={close} aria-label="Fechar menu">
              <X className="size-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200/70 bg-white/80 px-4 py-3 backdrop-blur lg:hidden">
        <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Abrir menu">
          <Menu className="size-5" />
        </button>
        <span className="font-semibold text-slate-900">{user.clinic.name}</span>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10">
        <PlanNotices />
        <Outlet />
      </main>
    </div>
  );
}

/** Busca de paciente no menu: abre a lista de pacientes já filtrada. Ctrl+K (ou ⌘K) leva o cursor até ela. */
function PatientSearch({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <form
      role="search"
      className="side-search mx-3.5 mb-4 flex items-center gap-2 rounded-xl px-3 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        const q = text.trim();
        navigate(q ? `/pacientes?busca=${encodeURIComponent(q)}` : '/pacientes');
        setText('');
        input.current?.blur();
        onDone();
      }}
    >
      <Search className="size-4 shrink-0" />
      <input
        ref={input}
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Buscar paciente"
        aria-label="Buscar paciente"
        className="side-strong min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--side-muted)]"
      />
      <kbd className="side-kbd hidden rounded-md px-1.5 py-0.5 font-sans text-[10.5px] lg:inline">Ctrl K</kbd>
    </form>
  );
}
