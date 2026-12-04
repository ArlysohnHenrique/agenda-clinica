import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { Loading } from './OverviewTab';
import { AUDIT_ACTION_LABEL, formatDate, formatDateTime, platformKeys, type Governance, type PlatformAuditEntry } from './types';

export function GovernanceTab() {
  const { data, isLoading } = useQuery({ queryKey: platformKeys.governance, queryFn: () => api.get<Governance>('/platform/governance') });
  if (isLoading || !data) return <Loading />;
  const { security: s, lgpd: l } = data;
  const consentPct = l.patients ? Math.round(((l.patients - l.patientsWithoutConsent) / l.patients) * 100) : 100;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="font-semibold text-slate-900">Segurança das contas</h3>
          <dl className="mt-4 space-y-2 text-sm">
            <Item label="Senhas erradas (24 h / 7 dias)" value={`${s.failedLogins24h} / ${s.failedLogins7d}`} warn={s.failedLogins24h >= 20} />
            <Item label="Contas bloqueadas agora por senha errada" value={s.lockedAccounts} warn={s.lockedAccounts > 0} />
            <Item
              label="Suspeita de sessão roubada (30 dias)"
              value={s.sessionTheftSuspected30d}
              warn={s.sessionTheftSuspected30d > 0}
              help="Um token de login antigo foi reaproveitado; o sistema encerrou as sessões da conta."
            />
            <Item label="Cadastros aguardando confirmar e-mail" value={s.unverifiedAccounts} />
            <Item label="Sessões abertas" value={s.activeSessions} />
          </dl>
        </Card>

        <Card className="p-5">
          <h3 className="font-semibold text-slate-900">LGPD e dados de pacientes</h3>
          <dl className="mt-4 space-y-2 text-sm">
            <Item label="Pacientes com consentimento registrado" value={`${consentPct}% (${l.patientsWithoutConsent} sem)`} warn={consentPct < 90} />
            <Item label="Pedidos de acesso atendidos (exportações)" value={`${l.exportsLast30} em 30 d · ${l.exportsTotal} no total`} />
            <Item label="Pacientes anonimizados (eliminação)" value={`${l.anonymizationsLast30} em 30 d · ${l.patientsAnonymized} no total`} />
            <Item label="Registros de prontuário (todos cifrados)" value={l.encryptedRecords} />
            <Item
              label="Trilha de auditoria das clínicas"
              value={`${l.auditEntries.toLocaleString('pt-BR')} registros`}
              help={`Guardada por ${l.auditRetentionDays} dias (${Math.round(l.auditRetentionDays / 365)} anos)${l.oldestAuditAt ? `; o mais antigo é de ${formatDate(l.oldestAuditAt)}` : ''}.`}
            />
          </dl>
        </Card>
      </div>

      <AdminsCard admins={data.admins} />

      <Card className="p-5 text-sm text-slate-600">
        <h3 className="font-semibold text-slate-900">Como o painel protege os dados</h3>
        <ul className="mt-3 list-disc space-y-1.5 pl-5">
          <li>Só entram os e-mails da variável PLATFORM_ADMIN_EMAILS do Railway, sempre com o código do app autenticador. A lista não muda pelo painel.</li>
          <li>O painel fica liberado por 30 minutos depois do código e pode ser bloqueado a qualquer momento.</li>
          <li>Nenhuma tela mostra nome, CPF, contato ou prontuário de pacientes: só números. A clínica é a controladora desses dados; a plataforma, operadora.</li>
          <li>Chaves e tokens ficam criptografados e nunca aparecem inteiros. Chaves centrais (banco, login, criptografia do prontuário) só mudam no Railway.</li>
          <li>Tudo o que é feito aqui fica na trilha abaixo, com data, pessoa e IP.</li>
        </ul>
      </Card>

      <AuditCard />
    </div>
  );
}

function Item({ label, value, warn, help }: { label: string; value: string | number; warn?: boolean; help?: string }) {
  return (
    <div>
      <div className="flex justify-between gap-3">
        <dt className="text-slate-600">{label}</dt>
        <dd className={warn ? 'font-semibold text-amber-700' : 'font-semibold text-slate-900'}>{value}</dd>
      </div>
      {help && <p className="text-xs text-slate-400">{help}</p>}
    </div>
  );
}

function AdminsCard({ admins }: { admins: Governance['admins'] }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [resetting, setResetting] = useState<Governance['admins'][number] | null>(null);
  const reset = useMutation({
    mutationFn: (userId: string) => api.delete(`/platform/admins/${userId}/totp`),
    onSuccess: () => {
      toast.success('2FA redefinido: a pessoa configura de novo no próximo acesso');
      setResetting(null);
      void queryClient.invalidateQueries({ queryKey: ['platform'] });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível redefinir'),
  });

  return (
    <Card className="p-5">
      <h3 className="font-semibold text-slate-900">Administradores da plataforma</h3>
      <ul className="mt-3 divide-y divide-slate-100 text-sm">
        {admins.map((a) => (
          <li key={a.email} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div>
              <p className="font-medium text-slate-900">{a.name ?? a.email}</p>
              <p className="text-xs text-slate-500">
                {a.email} · último acesso {formatDateTime(a.lastAccessAt)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!a.hasAccount ? (
                <Badge className="bg-amber-50 text-amber-800">ainda sem conta no sistema</Badge>
              ) : a.totpEnabled ? (
                <Badge className="bg-emerald-50 text-emerald-700">
                  <ShieldCheck className="mr-1 inline size-3" />
                  2FA ativo
                </Badge>
              ) : (
                <Badge className="bg-amber-50 text-amber-800">
                  <ShieldAlert className="mr-1 inline size-3" />
                  2FA pendente
                </Badge>
              )}
              {a.userId && a.totpEnabled && a.userId !== user?.id && (
                <Button variant="ghost" size="sm" onClick={() => setResetting(a)}>
                  Redefinir 2FA
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-500">Perdeu o celular? O outro administrador redefine o 2FA aqui, e a pessoa configura de novo ao entrar.</p>
      <Modal
        open={!!resetting}
        title="Redefinir a verificação em duas etapas?"
        description={`${resetting?.email ?? ''} vai precisar ler um QR code novo no próximo acesso ao painel.`}
        onClose={() => setResetting(null)}
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setResetting(null)}>
            Cancelar
          </Button>
          <Button variant="danger" loading={reset.isPending} onClick={() => resetting?.userId && reset.mutate(resetting.userId)}>
            Redefinir
          </Button>
        </div>
      </Modal>
    </Card>
  );
}

function AuditCard() {
  const { data = [], isLoading } = useQuery({ queryKey: platformKeys.audit, queryFn: () => api.get<PlatformAuditEntry[]>('/platform/audit') });
  return (
    <Card className="overflow-x-auto">
      <div className="p-5 pb-0">
        <h3 className="font-semibold text-slate-900">Trilha do painel</h3>
        <p className="mt-1 text-sm text-slate-500">Últimas 200 ações feitas no painel da plataforma.</p>
      </div>
      {isLoading ? (
        <Loading />
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead className="border-y border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-5 py-2.5">Quando</th>
              <th className="px-5 py-2.5">Quem</th>
              <th className="px-5 py-2.5">O quê</th>
              <th className="px-5 py-2.5">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((e) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap px-5 py-2.5 text-slate-600">{formatDateTime(e.createdAt)}</td>
                <td className="px-5 py-2.5 text-slate-600">{e.email}</td>
                <td className="px-5 py-2.5">
                  <p className={e.action.endsWith('FAILED') ? 'text-rose-700' : 'text-slate-900'}>{AUDIT_ACTION_LABEL[e.action] ?? e.action}</p>
                  {(e.target || e.detail) && <p className="text-xs text-slate-500">{[e.target, e.detail].filter(Boolean).join(' · ')}</p>}
                </td>
                <td className="px-5 py-2.5 text-xs text-slate-500">{e.ip ?? '—'}</td>
              </tr>
            ))}
            {data.length === 0 && (
              <tr>
                <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                  Nada registrado ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </Card>
  );
}
