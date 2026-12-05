import { clsx } from 'clsx';
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { PageHeader } from '@/components/ui/misc';
import { GoogleConnectCard } from '@/features/agenda/GoogleConnectCard';
import { CalendarFeedCard } from '@/features/calendar/CalendarFeedCard';
import { ProfessionalProfileCard } from '@/features/documents/ProfessionalProfileCard';
import { PaymentSettingsCard } from '@/features/payments/PaymentSettingsCard';
import { AccountTab } from '@/features/settings/AccountTab';
import { BookingTab, ClinicDataTab, HoursTab, WhatsAppSettingsTab } from '@/features/settings/ClinicTabs';
import type { Role } from '@/types';

type Tab = 'conta' | 'documentos' | 'horarios' | 'agendamento' | 'whatsapp' | 'google' | 'pagamentos' | 'clinica';

const ATTEND: Role[] = ['ADMIN', 'PROFESSIONAL'];
/** Cada perfil só vê as abas dele (a recepção vê só Minha conta). */
const TABS: { id: Tab; label: string; roles: Role[] }[] = [
  { id: 'conta', label: 'Minha conta', roles: ['ADMIN', 'PROFESSIONAL', 'RECEPTIONIST'] },
  { id: 'documentos', label: 'Documentos', roles: ATTEND },
  { id: 'horarios', label: 'Horários', roles: ATTEND },
  { id: 'agendamento', label: 'Agendamento online', roles: ATTEND },
  { id: 'whatsapp', label: 'WhatsApp', roles: ['ADMIN'] },
  { id: 'google', label: 'Google', roles: ATTEND },
  { id: 'pagamentos', label: 'Pagamentos', roles: ['ADMIN'] },
  { id: 'clinica', label: 'Clínica', roles: ['ADMIN'] },
];

/** Configurações: tudo num lugar só, em abas (?aba=google abre direto na aba, como na volta do login do Google). */
export function SettingsPage() {
  const { user, hasRole } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs = TABS.filter((t) => hasRole(...t.roles));
  const tab = tabs.find((t) => t.id === params.get('aba'))?.id ?? 'conta';
  const listRef = useRef<HTMLDivElement>(null);
  // No celular as abas rolam de lado: mostra a aba aberta (ex.: ao voltar do Google ou de um link).
  useEffect(() => {
    const center = () => {
      const list = listRef.current;
      const active = list?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (list && active) list.scrollLeft = active.offsetLeft - list.offsetLeft - (list.clientWidth - active.offsetWidth) / 2;
    };
    center();
    // A fonte pode terminar de carregar depois e alargar as abas.
    void document.fonts.ready.then(center);
  }, [tab]);
  if (!user) return null;

  const select = (id: Tab) => setParams({ aba: id }, { replace: true });

  return (
    <>
      <PageHeader title="Configurações" />
      <div ref={listRef} className="mb-6 flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => select(t.id)}
            className={clsx(
              '-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition sm:px-4',
              tab === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'conta' && <AccountTab />}
      {tab === 'documentos' && <ProfessionalProfileCard userId={user.id} />}
      {tab === 'horarios' && <HoursTab />}
      {tab === 'agendamento' && <BookingTab />}
      {tab === 'whatsapp' && <WhatsAppSettingsTab />}
      {tab === 'google' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <GoogleConnectCard />
          <CalendarFeedCard />
        </div>
      )}
      {tab === 'pagamentos' && <PaymentSettingsCard />}
      {tab === 'clinica' && <ClinicDataTab />}
    </>
  );
}
