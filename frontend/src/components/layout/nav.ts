import { BadgeCheck, Building2, CalendarDays, LayoutDashboard, Settings, ShieldCheck, Users, UsersRound, Wallet } from 'lucide-react';
import type { Role } from '@/types';

export interface NavItem {
  to: string;
  label: string;
  /** Nome curto para a barra do tema Sereno. */
  short?: string;
  icon: typeof CalendarDays;
  roles?: Role[];
  /** Só para administradores da plataforma. */
  platform?: boolean;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

/** Menu em grupos: o que é do dia a dia primeiro, depois a gestão e por fim a conta. */
export const NAV: NavSection[] = [
  { title: 'Visão geral', items: [{ to: '/', label: 'Painel', icon: LayoutDashboard }] },
  {
    title: 'Atendimento',
    items: [
      { to: '/agenda', label: 'Agenda', icon: CalendarDays },
      { to: '/pacientes', label: 'Pacientes e prontuários', short: 'Pacientes', icon: UsersRound },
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
