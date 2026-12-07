import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { BackupsTab } from '@/features/platform/BackupsTab';
import { ClinicsTab } from '@/features/platform/ClinicsTab';
import { GovernanceTab } from '@/features/platform/GovernanceTab';
import { Loading, OverviewTab } from '@/features/platform/OverviewTab';
import { PlatformAccess } from '@/features/platform/PlatformAccess';
import { PricingTab } from '@/features/platform/PricingTab';
import { SettingsTab } from '@/features/platform/SettingsTab';
import { SuggestionsTab } from '@/features/platform/SuggestionsTab';
import { WhatsAppTab } from '@/features/platform/WhatsAppTab';
import { platformKeys, type PlatformStatus } from '@/features/platform/types';
import { api, ApiError } from '@/lib/api';

const TABS = [
  { id: 'overview', label: 'Visão geral' },
  { id: 'clinics', label: 'Clínicas e planos' },
  { id: 'pricing', label: 'Preços' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'settings', label: 'Configurações' },
  { id: 'suggestions', label: 'Sugestões' },
  { id: 'governance', label: 'Governança' },
  { id: 'backups', label: 'Backups e chave' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** Painel da plataforma: só para quem administra o sistema (lista no Railway + 2FA). */
export function PlatformPage() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  // Volta do login do Google (conexão do Drive dos backups): abre a aba de backups e mostra o resultado.
  const [tab, setTab] = useState<TabId>(params.get('drive') ? 'backups' : 'overview');
  useEffect(() => {
    const drive = params.get('drive');
    if (!drive) return;
    if (drive === 'conectado') toast.success('Google Drive conectado. Os backups diários saem toda madrugada, às 4h.');
    else if (drive === 'cancelado') toast.info('Conexão com o Google Drive cancelada.');
    else if (drive === 'sem-permissao') toast.error('O Google não deu permissão para criar arquivos no Drive. Conecte de novo e marque a permissão.');
    else toast.error('Não foi possível conectar o Google Drive. Tente de novo.');
    setParams({}, { replace: true });
  }, [params, setParams]);
  const { data: status, error, isLoading } = useQuery({
    queryKey: platformKeys.status,
    queryFn: () => api.get<PlatformStatus>('/platform/status'),
    retry: false,
  });

  // Passados os 30 minutos, volta para a tela do código.
  const unlockedUntil = status?.unlockedUntil ? new Date(status.unlockedUntil).getTime() : 0;
  useEffect(() => {
    if (!unlockedUntil) return;
    const timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['platform'] }), Math.max(0, unlockedUntil - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [unlockedUntil, queryClient]);

  const lock = useMutation({
    mutationFn: () => api.post('/platform/lock'),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ['platform'] });
      void queryClient.invalidateQueries({ queryKey: platformKeys.status });
    },
  });

  if (error instanceof ApiError && error.status === 404) return <Navigate to="/" replace />;
  if (isLoading || !status) return <Loading />;
  if (!status.unlockedUntil) return <PlatformAccess status={status} />;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-brand-600 text-white">
              <ShieldCheck className="size-5" />
            </span>
            <div>
              <h1 className="font-semibold text-slate-900">Painel da plataforma</h1>
              <p className="text-xs text-slate-500">
                {status.name} · liberado até {new Date(status.unlockedUntil).toLocaleTimeString('pt-BR', { timeStyle: 'short' })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/" className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
              <ArrowLeft className="size-4" /> Voltar ao sistema
            </Link>
            <Button variant="secondary" size="sm" loading={lock.isPending} onClick={() => lock.mutate()}>
              <Lock className="size-4" /> Bloquear painel
            </Button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-6" aria-label="Seções do painel">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={clsx(
                'whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium',
                tab === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-6">
        {tab === 'overview' && <OverviewTab />}
        {tab === 'clinics' && <ClinicsTab />}
        {tab === 'pricing' && <PricingTab />}
        {tab === 'whatsapp' && <WhatsAppTab />}
        {tab === 'settings' && <SettingsTab />}
        {tab === 'suggestions' && <SuggestionsTab />}
        {tab === 'governance' && <GovernanceTab />}
        {tab === 'backups' && <BackupsTab />}
      </main>
    </div>
  );
}
