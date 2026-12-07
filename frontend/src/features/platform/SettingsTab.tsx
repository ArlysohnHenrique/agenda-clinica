import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Lock, XCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Badge, Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { Loading } from './OverviewTab';
import { formatDateTime, platformKeys, type SettingGroup, type SettingsResponse, type SettingView } from './types';

const GROUPS: { id: SettingGroup; title: string; description: string }[] = [
  { id: 'google', title: 'Google (sala do Meet)', description: 'Cliente OAuth do Google Cloud usado para criar uma sala do Meet por sessão.' },
  { id: 'mercadopago', title: 'Mercado Pago', description: 'App para as clínicas conectarem a conta delas e a conta da plataforma que recebe as assinaturas.' },
  { id: 'email', title: 'E-mail', description: 'Envio da confirmação de cadastro.' },
  { id: 'whatsapp', title: 'WhatsApp (lembretes)', description: 'API oficial da Meta para lembretes automáticos.' },
  { id: 'system', title: 'Sistema', description: 'Demonstração pública, retenção da auditoria e token do Railway (backups).' },
];

const SOURCE: Record<SettingView['source'], { label: string; style: string }> = {
  panel: { label: 'painel', style: 'bg-brand-50 text-brand-700' },
  railway: { label: 'Railway', style: 'bg-slate-100 text-slate-700' },
  none: { label: 'não definido', style: 'bg-amber-50 text-amber-800' },
};

export function SettingsTab() {
  const { data, isLoading } = useQuery({ queryKey: platformKeys.settings, queryFn: () => api.get<SettingsResponse>('/platform/settings') });
  if (isLoading || !data) return <Loading />;
  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-600">
        O valor salvo aqui vale no lugar da variável do Railway, na hora, sem publicar de novo. Fica criptografado no banco e as chaves
        secretas nunca aparecem inteiras. Cada mudança fica na trilha (só o nome da configuração, nunca o valor).
      </p>
      {GROUPS.map((group) => (
        <GroupCard key={group.id} group={group} settings={data.editable.filter((s) => s.group === group.id)} />
      ))}
      <Card className="p-5">
        <h3 className="flex items-center gap-2 font-semibold text-slate-900">
          <Lock className="size-4 text-slate-500" /> Só no Railway
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          Trocar estas pelo painel derrubaria o sistema ou deixaria o prontuário ilegível para sempre. Mude direto nas variáveis do Railway.
        </p>
        <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          {data.locked.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              {s.configured ? <CheckCircle2 className="size-4 text-emerald-600" /> : <XCircle className="size-4 text-rose-500" />}
              <span className="text-slate-700">{s.label}</span>
              <code className="text-xs text-slate-400">{s.key}</code>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function GroupCard({ group, settings }: { group: (typeof GROUPS)[number]; settings: SettingView[] }) {
  const queryClient = useQueryClient();
  // Só os campos mexidos vão para o servidor; null = voltar ao Railway.
  const [draft, setDraft] = useState<Record<string, string | null>>({});
  const dirty = Object.keys(draft).length > 0;

  const mutation = useMutation({
    mutationFn: () => api.put<SettingsResponse>('/platform/settings', { values: draft }),
    onSuccess: (data) => {
      queryClient.setQueryData(platformKeys.settings, { editable: data.editable, locked: data.locked });
      void queryClient.invalidateQueries({ queryKey: platformKeys.audit });
      setDraft({});
      toast.success(`${group.title}: configurações salvas`);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar'),
  });

  const set = (key: string, value: string | null) => setDraft((d) => ({ ...d, [key]: value }));
  const unset = (key: string) =>
    setDraft((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });

  return (
    <Card className="p-5">
      <h3 className="font-semibold text-slate-900">{group.title}</h3>
      <p className="mt-1 text-sm text-slate-500">{group.description}</p>
      <div className="mt-4 space-y-4">
        {settings.map((s) => {
          const pending = s.key in draft;
          const resetting = pending && draft[s.key] === null;
          const hint = [s.help, s.updatedAt ? `Mudado no painel em ${formatDateTime(s.updatedAt)}` : null].filter(Boolean).join(' · ');
          return (
            <div key={s.key} className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              {s.options ? (
                <Select
                  label={`${s.label} (${s.key})`}
                  value={pending && !resetting ? (draft[s.key] ?? '') : (s.display ?? '')}
                  onChange={(e) => set(s.key, e.target.value)}
                  hint={hint || undefined}
                >
                  {!s.display && <option value="">—</option>}
                  {s.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  label={`${s.label} (${s.key})`}
                  type={s.secret ? 'password' : 'text'}
                  autoComplete="off"
                  value={pending && !resetting ? (draft[s.key] ?? '') : ''}
                  placeholder={resetting ? 'volta ao valor do Railway' : (s.display ?? 'não definido')}
                  onChange={(e) => (e.target.value === '' ? unset(s.key) : set(s.key, e.target.value))}
                  hint={hint || undefined}
                />
              )}
              <div className="flex items-center gap-2 pb-1 sm:pb-7">
                <Badge className={SOURCE[s.source].style}>{SOURCE[s.source].label}</Badge>
                {s.source === 'panel' && !resetting && (
                  <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => set(s.key, null)}>
                    voltar ao Railway
                  </button>
                )}
                {resetting && (
                  <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => unset(s.key)}>
                    desfazer
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        {dirty && (
          <Button variant="ghost" size="sm" onClick={() => setDraft({})}>
            Descartar
          </Button>
        )}
        <Button size="sm" disabled={!dirty} loading={mutation.isPending} onClick={() => mutation.mutate()}>
          Salvar {group.title.split(' ')[0]}
        </Button>
      </div>
    </Card>
  );
}
