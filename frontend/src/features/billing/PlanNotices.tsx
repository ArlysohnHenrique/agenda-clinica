import { useQuery } from '@tanstack/react-query';
import { Clock, Gift, Lock, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { PLAN_LABEL } from '@/features/platform/types';
import { api } from '@/lib/api';
import { onPlanLimit, type PlanLimitInfo } from '@/lib/planLimit';
import { Celebration } from './Celebration';
import { billingKey, type BillingStatus } from './types';

const DAY = 86_400_000;
const BR_DATE = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / DAY));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Lembra no navegador que um aviso já foi visto (por clínica). */
function useSeen(key: string, storage: Storage = localStorage): [boolean, () => void] {
  const [seen, setSeen] = useState(() => storage.getItem(key) === '1');
  useEffect(() => setSeen(storage.getItem(key) === '1'), [key, storage]);
  return [
    seen,
    () => {
      storage.setItem(key, '1');
      setSeen(true);
    },
  ];
}

/** Avisos do plano no topo das telas: boas-vindas ao teste grátis, fim do teste, vencimento e limites. */
export function PlanNotices() {
  const { user, hasRole } = useAuth();
  const admin = hasRole('ADMIN');
  const { data } = useQuery({ queryKey: billingKey, queryFn: () => api.get<BillingStatus>('/billing'), enabled: admin, staleTime: 60_000 });

  return (
    <>
      {admin && data && !data.demo && user && <AdminNotices data={data} clinicId={user.clinic.id} />}
      <PlanLimitModal admin={admin} />
    </>
  );
}

function AdminNotices({ data, clinicId }: { data: BillingStatus; clinicId: string }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [welcomeSeen, markWelcome] = useSeen(`aviso-boas-vindas:${clinicId}`);
  const [endedSeen, markEnded] = useSeen(`aviso-fim-teste:${clinicId}`);
  const goPlans = () => navigate('/assinatura');

  const banner = bannerFor(data);
  return (
    <>
      {banner && pathname !== '/assinatura' && <Banner {...banner} clinicId={clinicId} onAction={goPlans} />}

      <Modal open={!!data.trialEndsAt && !welcomeSeen} title="Parabéns, sua conta está pronta!" onClose={markWelcome} decoration={<Celebration />}>
        <div className="text-center">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-brand-50 text-brand-600">
            <Gift className="size-8" />
          </span>
          <p className="mt-4 text-lg font-semibold text-slate-900">
            Você ganhou {data.trialEndsAt ? plural(Math.max(1, daysLeft(data.trialEndsAt)), 'dia', 'dias') : ''} do plano Profissional grátis!
          </p>
          <p className="mt-2 text-sm text-slate-600">
            Até {data.trialEndsAt && BR_DATE(data.trialEndsAt)} use tudo sem limite: pacientes, cobrança por link, salas do Meet, recepção e lembretes por
            WhatsApp. Depois, a conta passa ao plano Gratuito sem perder nada do que você cadastrou.
          </p>
          <Button className="mt-6 w-full" onClick={markWelcome}>
            Começar a usar
          </Button>
        </div>
      </Modal>

      <Modal open={!!data.trialEnded && !endedSeen} title="Seu teste grátis terminou" onClose={markEnded}>
        <div className="space-y-4 text-sm text-slate-600">
          <p>
            Os dias grátis do plano Profissional acabaram em {data.trialEnded && BR_DATE(data.trialEnded)} e sua conta passou ao plano Gratuito. Nada foi
            apagado: seus pacientes, prontuários e agenda continuam aqui.
          </p>
          <p>
            No Gratuito, o que é novo tem limite: até {data.planLimits.FREE.maxPatients} pacientes ativos, {data.planLimits.FREE.dailyPaymentLinks} cobranças
            por link e {data.planLimits.FREE.dailyMeetings} salas do Meet por dia, sem recepção e sem lembretes por WhatsApp.
          </p>
          <p className="font-medium text-slate-900">Quer continuar com tudo liberado? Assine o plano que combina com você.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" onClick={markEnded}>
              Continuar no Gratuito
            </Button>
            <Button
              onClick={() => {
                markEnded();
                goPlans();
              }}
            >
              Ver planos
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

interface BannerInfo {
  id: string;
  tone: 'info' | 'warn';
  text: string;
  action: string;
}

/** O aviso mais importante do momento (um por vez). */
function bannerFor(data: BillingStatus): BannerInfo | null {
  if (data.trialEndsAt && daysLeft(data.trialEndsAt) <= 2) {
    const n = daysLeft(data.trialEndsAt);
    return {
      id: `teste-acabando-${data.trialEndsAt.slice(0, 10)}`,
      tone: 'info',
      text: `Seu teste grátis do Profissional termina ${n === 0 ? 'hoje' : `em ${plural(n, 'dia', 'dias')}`} (${BR_DATE(data.trialEndsAt)}). Assine para continuar sem limites.`,
      action: 'Ver planos',
    };
  }
  if (!data.trialEndsAt && data.expiresAt && daysLeft(data.expiresAt) <= 5) {
    const n = daysLeft(data.expiresAt);
    return {
      id: `plano-vencendo-${data.expiresAt.slice(0, 10)}`,
      tone: 'warn',
      text: `Seu plano ${PLAN_LABEL[data.plan]} vence ${n === 0 ? 'hoje' : `em ${plural(n, 'dia', 'dias')}`}. Renove antes: o novo período soma ao atual.`,
      action: 'Renovar',
    };
  }
  if (data.expiredPlan && !data.trialEnded) {
    return {
      id: `plano-vencido-${data.expiredPlan}`,
      tone: 'warn',
      text: `Seu plano ${PLAN_LABEL[data.expiredPlan]} venceu e a conta está no Gratuito. Nada foi apagado; renove para voltar a ter tudo liberado.`,
      action: 'Renovar',
    };
  }
  const max = data.usage.limits.maxPatients;
  if (max !== null && data.usage.patients >= max - 1) {
    return {
      id: `pacientes-${data.usage.patients}`,
      tone: data.usage.patients >= max ? 'warn' : 'info',
      text:
        data.usage.patients >= max
          ? `Você chegou a ${max} pacientes ativos, o limite do plano ${PLAN_LABEL[data.plan]}. Arquive quem encerrou o atendimento ou assine para cadastrar mais.`
          : `Você está usando ${data.usage.patients} de ${max} pacientes ativos do plano ${PLAN_LABEL[data.plan]}.`,
      action: 'Ver planos',
    };
  }
  return null;
}

function Banner({ id, tone, text, action, clinicId, onAction }: BannerInfo & { clinicId: string; onAction: () => void }) {
  // Fechado, volta só na próxima vez que abrir o sistema.
  const [hidden, hide] = useSeen(`faixa:${clinicId}:${id}`, sessionStorage);
  if (hidden) return null;
  return (
    <div
      role="status"
      className={`mb-6 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm ${
        tone === 'warn' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-sky-200 bg-sky-50 text-sky-900'
      }`}
    >
      <Clock className="size-4 shrink-0" />
      <p className="min-w-0 flex-1">{text}</p>
      <Button size="sm" onClick={onAction}>
        {action}
      </Button>
      <button type="button" onClick={hide} className="rounded-lg p-1 opacity-60 hover:opacity-100" aria-label="Fechar aviso">
        <X className="size-4" />
      </button>
    </div>
  );
}

const LIMIT_TITLE: Record<string, string> = {
  patients: 'Limite de pacientes do plano',
  professionals: 'Limite de profissionais do plano',
  receptionists: 'Recepção não incluída no plano',
  paymentLinks: 'Limite de cobranças de hoje',
  meetings: 'Limite de salas do Meet de hoje',
  reminders: 'Lembretes não incluídos no plano',
};

/** Janela que aparece quando uma ação esbarra no limite do plano. */
function PlanLimitModal({ admin }: { admin: boolean }) {
  const navigate = useNavigate();
  const [info, setInfo] = useState<PlanLimitInfo | null>(null);
  useEffect(() => onPlanLimit(setInfo), []);
  const close = () => setInfo(null);

  return (
    <Modal open={!!info} title={LIMIT_TITLE[info?.limit ?? ''] ?? 'Limite do plano'} onClose={close}>
      <div className="space-y-4 text-sm text-slate-600">
        <div className="flex gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-50 text-amber-600">
            <Lock className="size-5" />
          </span>
          <p>{info?.message}</p>
        </div>
        <p>O que você já tem continua disponível; o limite vale só para o que é novo.</p>
        {admin ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" onClick={close}>
              Agora não
            </Button>
            <Button
              onClick={() => {
                close();
                navigate('/assinatura');
              }}
            >
              Ver planos
            </Button>
          </div>
        ) : (
          <>
            <p className="font-medium text-slate-900">Fale com o administrador da clínica para mudar de plano.</p>
            <Button className="w-full" variant="secondary" onClick={close}>
              Entendi
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
