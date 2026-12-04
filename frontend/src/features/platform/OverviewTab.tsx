import { useQuery } from '@tanstack/react-query';
import { BadgeDollarSign, Building2, CalendarCheck, CreditCard, Globe, UserRound, UsersRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { PLAN_LABEL, PLAN_STYLE, platformKeys, type Overview } from './types';

export function OverviewTab() {
  const { data, isLoading } = useQuery({ queryKey: platformKeys.overview, queryFn: () => api.get<Overview>('/platform/overview') });
  if (isLoading || !data) return <Loading />;
  const maxSignups = Math.max(1, ...data.signupsByMonth.map((m) => m.clinics));
  const totalPlans = Math.max(1, data.plans.reduce((sum, p) => sum + p.clinics, 0));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={Building2} label="Clínicas cadastradas" value={data.clinics} hint={`+${data.clinicsLast30} nos últimos 30 dias`} />
        <Stat icon={Globe} label="Clínicas ativas (30 dias)" value={data.activeClinicsLast30} hint="Marcaram ao menos um atendimento" />
        <Stat icon={UserRound} label="Contas de usuário" value={data.users} hint={`${data.professionals} profissionais`} />
        <Stat icon={UsersRound} label="Pacientes (total)" value={data.patients} hint="Só a contagem: sem acesso aos dados" />
        <Stat icon={CalendarCheck} label="Atendimentos" value={data.appointments} hint={`${data.appointmentsLast30} criados em 30 dias · ${data.onlineBookingsLast30} online`} />
        <Stat
          icon={BadgeDollarSign}
          label="Assinaturas (30 dias)"
          value={formatMoney(data.subscriptions.last30.cents)}
          hint={`${data.subscriptions.active} clínicas com plano pago · total ${formatMoney(data.subscriptions.total.cents)}`}
        />
        <Stat
          icon={CreditCard}
          label="Pagamentos das sessões (30 dias)"
          value={formatMoney(data.payments.last30.cents)}
          hint={`${data.payments.last30.count} pagos · total ${formatMoney(data.payments.total.cents)}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="font-semibold text-slate-900">Planos</h3>
          <div className="mt-4 space-y-3">
            {data.plans.map((p) => (
              <div key={p.plan}>
                <div className="flex justify-between text-sm">
                  <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${PLAN_STYLE[p.plan]}`}>{PLAN_LABEL[p.plan]}</span>
                  <span className="tabular-nums text-slate-700">{p.clinics}</span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-slate-100">
                  <div className="h-2 rounded-full bg-brand-500" style={{ width: `${(p.clinics / totalPlans) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            {data.plansExpiringIn7Days > 0
              ? `${data.plansExpiringIn7Days} plano(s) pago(s) vencem nos próximos 7 dias.`
              : 'Nenhum plano pago vence nos próximos 7 dias.'}
          </p>
        </Card>

        <Card className="p-5">
          <h3 className="font-semibold text-slate-900">Novas clínicas por mês</h3>
          <div className="mt-4 flex h-40 items-end gap-1.5" role="img" aria-label="Novas clínicas nos últimos 12 meses">
            {data.signupsByMonth.map((m) => (
              <div key={m.month} className="flex flex-1 flex-col items-center gap-1" title={`${monthLabel(m.month)}: ${m.clinics}`}>
                <span className="text-[10px] tabular-nums text-slate-500">{m.clinics || ''}</span>
                <div className="w-full rounded-t bg-brand-500" style={{ height: `${(m.clinics / maxSignups) * 110}px`, minHeight: m.clinics ? 4 : 1 }} />
                <span className="text-[10px] text-slate-400">{monthLabel(m.month).slice(0, 3)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <h3 className="font-semibold text-slate-900">Uso dos recursos</h3>
        <div className="mt-4 grid gap-4 text-sm sm:grid-cols-4">
          <Usage label="Mercado Pago conectado" value={data.integrations.mercadoPago} unit="clínicas" />
          <Usage label="Agendamento online ligado" value={data.integrations.onlineBooking} unit="clínicas" />
          <Usage label="Lembretes ligados" value={data.integrations.reminders} unit="clínicas" />
          <Usage label="Google (Meet) conectado" value={data.integrations.google} unit="profissionais" />
        </div>
      </Card>
      {(data.hiddenClinics.demo > 0 || data.hiddenClinics.test > 0) && (
        <p className="text-xs text-slate-500">
          Fora destes números: {data.hiddenClinics.demo} clínica(s) de demonstração e {data.hiddenClinics.test} cadastro(s) marcado(s) como teste.
        </p>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, hint }: { icon: LucideIcon; label: string; value: number | string; hint?: string }) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{label}</p>
        <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600">
          <Icon className="size-[18px]" />
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-slate-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  );
}

function Usage({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <div>
      <p className="text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
        {value} <span className="text-sm font-normal text-slate-500">{unit}</span>
      </p>
    </div>
  );
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
}

export function Loading() {
  return (
    <div className="grid place-items-center py-20">
      <Spinner className="size-7 text-brand-600" />
    </div>
  );
}
