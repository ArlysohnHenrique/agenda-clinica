import { clsx } from 'clsx';
import { BadgeCheck, Building2, CalendarDays, LayoutDashboard, LogOut, Menu, Settings, ShieldCheck, Stethoscope, Users, UsersRound, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Avatar } from '@/components/ui/misc';
import { PlanNotices } from '@/features/billing/PlanNotices';
import { ROLE_LABEL } from '@/lib/format';
import type { Role } from '@/types';

interface NavItem {
  to: string;
  label: string;
  icon: typeof CalendarDays;
  roles?: Role[];
  /** Só para administradores da plataforma. */
  platform?: boolean;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

/** Menu em grupos: o que é do dia a dia primeiro, depois a gestão e por fim a conta. */
const NAV: NavSection[] = [
  { title: 'Visão geral', items: [{ to: '/', label: 'Painel', icon: LayoutDashboard }] },
  {
    title: 'Atendimento',
    items: [
      { to: '/agenda', label: 'Agenda', icon: CalendarDays },
      { to: '/pacientes', label: 'Pacientes e prontuários', icon: UsersRound },
    ],
  },
  {
    title: 'Gestão da clínica',
    items: [
      { to: '/financeiro', label: 'Financeiro', icon: Wallet, roles: ['ADMIN', 'RECEPTIONIST'] },
      { to: '/equipe', label: 'Equipe', icon: Users, roles: ['ADMIN'] },
      { to: '/clinica', label: 'Configurações da clínica', icon: Building2, roles: ['ADMIN'] },
      { to: '/assinatura', label: 'Assinatura', icon: BadgeCheck, roles: ['ADMIN'] },
    ],
  },
  { title: 'Conta', items: [{ to: '/configuracoes', label: 'Minha conta', icon: Settings }] },
  { title: 'Plataforma', items: [{ to: '/plataforma', label: 'Painel da plataforma', icon: ShieldCheck, platform: true }] },
];

export function AppLayout() {
  const { user, logout, hasRole } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  if (!user) return null;

  const visible = (item: NavItem) => (!item.roles || hasRole(...item.roles)) && (!item.platform || user.platformAdmin);
  // Grupo sem nenhum item liberado para o papel do usuário não aparece.
  const sections = NAV.map((section) => ({ ...section, items: section.items.filter(visible) })).filter((section) => section.items.length > 0);

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-5 py-6">
        <div className="grid size-9 place-items-center rounded-xl bg-brand-600 text-white">
          <Stethoscope className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{user.clinic.name}</p>
          <p className="text-xs text-slate-500">Gestão do consultório</p>
        </div>
      </div>

      <nav className="flex-1 space-y-5 px-3 pb-2" aria-label="Menu principal">
        {sections.map((section) => (
          <div key={section.title}>
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{section.title}</p>
            <div className="space-y-0.5">
              {section.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                      isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                    )
                  }
                >
                  <Icon className="size-[18px] shrink-0" />
                  <span className="truncate">{label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="m-3 flex items-center gap-3 rounded-2xl bg-slate-50 p-3">
        <Avatar name={user.name} color={user.color} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-800">{user.name}</p>
          <p className="text-xs text-slate-500">{ROLE_LABEL[user.role]}</p>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="rounded-lg p-2 text-slate-400 hover:bg-white hover:text-slate-700"
          aria-label="Sair"
          title="Sair"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Menu fixo no desktop */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 overflow-y-auto border-r border-slate-200/70 bg-white lg:block">{sidebar}</aside>

      {/* Menu deslizante no celular */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-white shadow-xl">
            <button type="button" className="absolute right-3 top-3 rounded-lg p-2 text-slate-400" onClick={() => setMobileOpen(false)} aria-label="Fechar menu">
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
