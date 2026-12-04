import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { formatMoney, ROLE_LABEL } from '@/lib/format';
import { useDebounce } from '@/lib/useDebounce';
import { Loading } from './OverviewTab';
import {
  CYCLE_LABEL,
  formatDate,
  formatDateTime,
  PLAN_LABEL,
  PLAN_STYLE,
  platformKeys,
  type BillingCycle,
  type ClinicDetail,
  type ClinicRow,
  type Plan,
} from './types';

export function ClinicsTab() {
  const [q, setQ] = useState('');
  const [plan, setPlan] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const search = useDebounce(q.trim(), 300);
  const { data = [], isLoading } = useQuery({
    queryKey: platformKeys.clinics(search, plan),
    queryFn: () => api.get<ClinicRow[]>('/platform/clinics', { q: search || undefined, plan: plan || undefined }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-64 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-[38px] size-4 text-slate-400" />
          <Input label="Buscar" placeholder="Nome da clínica, endereço ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" />
        </div>
        <Select label="Plano" value={plan} onChange={(e) => setPlan(e.target.value)} containerClassName="w-48">
          <option value="">Todos</option>
          {(Object.keys(PLAN_LABEL) as Plan[]).map((p) => (
            <option key={p} value={p}>
              {PLAN_LABEL[p]}
            </option>
          ))}
        </Select>
      </div>

      {isLoading ? (
        <Loading />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Clínica</th>
                <th className="px-4 py-3">Plano</th>
                <th className="px-4 py-3 text-right">Usuários</th>
                <th className="px-4 py-3 text-right">Pacientes</th>
                <th className="px-4 py-3 text-right">Atend. 30 d</th>
                <th className="px-4 py-3">Último acesso</th>
                <th className="px-4 py-3">Cadastro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpenId(c.id)}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">
                      {c.name} {c.demo && <Badge className="ml-1 bg-amber-100 text-amber-800">demonstração</Badge>}
                      {c.onTrial && <Badge className="ml-1 bg-sky-100 text-sky-800">teste grátis</Badge>}
                      {c.isTest && <Badge className="ml-1 bg-violet-100 text-violet-800">teste</Badge>}
                    </p>
                    <p className="text-xs text-slate-500">{c.owner ? `${c.owner.name} · ${c.owner.email}` : 'sem administrador'}</p>
                  </td>
                  <td className="px-4 py-3">
                    <PlanBadge plan={c.plan} expired={c.planExpired} />
                    {c.planExpiresAt && <p className="mt-1 text-xs text-slate-500">até {formatDate(c.planExpiresAt)}</p>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.users}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.patients}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.appointmentsLast30}</td>
                  <td className="px-4 py-3 text-slate-600">{formatDateTime(c.lastLoginAt)}</td>
                  <td className="px-4 py-3 text-slate-600">{formatDate(c.createdAt)}</td>
                </tr>
              ))}
              {data.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Nenhuma clínica encontrada.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      )}
      {data.length >= 200 && <p className="text-xs text-slate-500">Mostrando as 200 mais recentes. Use a busca para achar as demais.</p>}
      {openId && <ClinicModal id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function PlanBadge({ plan, expired }: { plan: Plan; expired?: boolean }) {
  return (
    <Badge className={expired ? 'bg-rose-50 text-rose-700' : PLAN_STYLE[plan]}>
      {PLAN_LABEL[plan]}
      {expired ? ' (vencido)' : ''}
    </Badge>
  );
}

function ClinicModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: platformKeys.clinic(id), queryFn: () => api.get<ClinicDetail>(`/platform/clinics/${id}`) });
  return (
    <Modal open title={data?.name ?? 'Clínica'} description="Contas e números da clínica. Dados de pacientes não são exibidos." onClose={onClose}>
      {isLoading || !data ? <Loading /> : <ClinicDetailView clinic={data} />}
    </Modal>
  );
}

function ClinicDetailView({ clinic }: { clinic: ClinicDetail }) {
  const c = clinic.counts;
  return (
    <div className="space-y-6 text-sm">
      <TestToggle clinic={clinic} />
      <PlanForm clinic={clinic} />

      <section>
        <h4 className="font-semibold text-slate-900">Números</h4>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-slate-600">
          <Row label="Pacientes" value={c.patients} />
          <Row label="Sem consentimento LGPD" value={c.patientsWithoutConsent} warn={c.patientsWithoutConsent > 0} />
          <Row label="Anonimizados" value={c.patientsAnonymized} />
          <Row label="Atendimentos" value={`${c.appointments} (${c.appointmentsLast30} em 30 d)`} />
          <Row label="Registros de prontuário" value={c.records} />
          <Row label="Lançamentos financeiros" value={c.financialEntries} />
          <Row label="Pagamentos online" value={`${c.paymentsPaid} · ${formatMoney(c.paymentsPaidCents)}`} />
        </dl>
      </section>

      <section>
        <h4 className="font-semibold text-slate-900">Recursos</h4>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-slate-600">
          <Row label="Agendamento online" value={clinic.onlineBookingEnabled ? `ligado (/agendar/${clinic.slug ?? ''})` : 'desligado'} />
          <Row label="Lembretes" value={clinic.remindersEnabled ? 'ligados' : 'desligados'} />
          <Row label="Mercado Pago" value={clinic.mercadoPagoConnected ? (clinic.mpAccountName ?? 'conectado') : 'não conectado'} />
          <Row label="Cadastro" value={formatDate(clinic.createdAt)} />
        </dl>
      </section>

      <section>
        <h4 className="font-semibold text-slate-900">Usuários ({clinic.users.length})</h4>
        <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-100">
          {clinic.users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div>
                <p className="font-medium text-slate-900">{u.name}</p>
                <p className="text-xs text-slate-500">
                  {u.email} · {ROLE_LABEL[u.role]}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {!u.active && <Badge className="bg-slate-200 text-slate-700">inativo</Badge>}
                {u.locked && <Badge className="bg-rose-50 text-rose-700">bloqueado por senha errada</Badge>}
                {!u.emailVerifiedAt && <Badge className="bg-amber-50 text-amber-800">e-mail não confirmado</Badge>}
                {u.googleConnectedAt && <Badge className="bg-sky-50 text-sky-700">Google</Badge>}
                <span className="text-slate-500">último acesso {formatDateTime(u.lastLoginAt)}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Row({ label, value, warn }: { label: string; value: string | number; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd className={warn ? 'font-medium text-amber-700' : 'font-medium text-slate-900'}>{value}</dd>
    </div>
  );
}

function PlanForm({ clinic }: { clinic: ClinicDetail }) {
  const queryClient = useQueryClient();
  const [plan, setPlan] = useState<Plan>(clinic.plan);
  const [cycle, setCycle] = useState<BillingCycle | ''>(clinic.planCycle ?? '');
  const [expires, setExpires] = useState(clinic.planExpiresAt ? clinic.planExpiresAt.slice(0, 10) : '');
  const free = plan === 'FREE';

  const mutation = useMutation({
    mutationFn: () =>
      api.put(`/platform/clinics/${clinic.id}/plan`, {
        plan,
        cycle: free ? null : cycle || null,
        // Vale até o fim do dia escolhido (horário de Brasília).
        expiresAt: free || !expires ? null : new Date(`${expires}T23:59:59-03:00`).toISOString(),
      }),
    onSuccess: () => {
      toast.success('Plano atualizado');
      void queryClient.invalidateQueries({ queryKey: ['platform'] });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível mudar o plano'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    mutation.mutate();
  };

  return (
    <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex items-center justify-between">
        <h4 className="font-semibold text-slate-900">Plano</h4>
        {clinic.planUpdatedAt && <span className="text-xs text-slate-500">mudado em {formatDateTime(clinic.planUpdatedAt)}</span>}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Select label="Plano" value={plan} onChange={(e) => setPlan(e.target.value as Plan)}>
          {(Object.keys(PLAN_LABEL) as Plan[]).map((p) => (
            <option key={p} value={p}>
              {PLAN_LABEL[p]}
            </option>
          ))}
        </Select>
        <Select label="Ciclo" value={cycle} disabled={free} onChange={(e) => setCycle(e.target.value as BillingCycle | '')}>
          <option value="">—</option>
          {(Object.keys(CYCLE_LABEL) as BillingCycle[]).map((c) => (
            <option key={c} value={c}>
              {CYCLE_LABEL[c]}
            </option>
          ))}
        </Select>
        <Input label="Vale até" type="date" value={expires} disabled={free} onChange={(e) => setExpires(e.target.value)} hint={free ? undefined : 'Vazio: sem vencimento'} />
      </div>
      <div className="mt-3 flex justify-end">
        <Button type="submit" size="sm" loading={mutation.isPending}>
          Salvar plano
        </Button>
      </div>
    </form>
  );
}

function TestToggle({ clinic }: { clinic: ClinicDetail }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (isTest: boolean) => api.put(`/platform/clinics/${clinic.id}/test`, { isTest }),
    onSuccess: (_data, isTest) => {
      toast.success(isTest ? 'Marcado como teste: fora dos relatórios' : 'Voltou a contar nos relatórios');
      void queryClient.invalidateQueries({ queryKey: ['platform'] });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível mudar'),
  });
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-violet-200 bg-violet-50 p-4">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-violet-600"
        checked={clinic.isTest}
        disabled={mutation.isPending || clinic.demo}
        onChange={(e) => mutation.mutate(e.target.checked)}
      />
      <span>
        <span className="font-semibold text-slate-900">Cadastro de teste</span>
        <span className="block text-xs text-slate-600">
          {clinic.demo
            ? 'A clínica de demonstração já fica fora dos relatórios.'
            : 'Fica fora de todos os números do painel (clínicas, pacientes, atendimentos, assinaturas e governança). A conta continua funcionando normalmente.'}
        </span>
      </span>
    </label>
  );
}
