import { useMutation, useQuery } from "@tanstack/react-query";
import { clsx } from "clsx";
import { Check, CreditCard, Minus, QrCode, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Badge, Card, PageHeader } from "@/components/ui/misc";
import { Spinner } from "@/components/ui/Spinner";
import {
  CYCLE_LABEL,
  PLAN_LABEL,
  type BillingCycle,
  type Plan,
  type PlanLimits,
  type PriceOption,
} from "@/features/platform/types";
import { api, ApiError } from "@/lib/api";
import { formatMoney, METHOD_LABEL } from "@/lib/format";
import type { PaymentMethod } from "@/types";

interface BillingStatus {
  plan: Plan;
  cycle: BillingCycle | null;
  expiresAt: string | null;
  expiredPlan: Plan | null;
  available: boolean;
  passFees: boolean;
  options: PriceOption[];
  history: {
    id: string;
    plan: Plan;
    cycle: BillingCycle;
    paidCents: number;
    method: PaymentMethod | null;
    paidAt: string;
    periodStart: string;
    periodEnd: string;
  }[];
  trialEndsAt: string | null;
  usage: {
    limits: PlanLimits;
    patients: number;
    professionals: number;
    receptionists: number;
    paymentLinksLeftToday: number | null;
  };
  planLimits: Record<Plan, PlanLimits>;
}

const PLAN_TEXT: Record<Plan, string> = {
  FREE: "Para começar e conhecer o sistema.",
  PROFESSIONAL: "Para o psicólogo que atende sozinho.",
  CLINIC: "Para clínicas com vários profissionais e recepção.",
};

const count = (n: number | null, one: string, many: string, none?: string) =>
  n === null
    ? `${many[0].toUpperCase()}${many.slice(1)} sem limite`
    : n === 0 && none
      ? none
      : `${n === 1 ? `1 ${one}` : `Até ${n} ${many}`}`;

/** O que cada plano inclui, a partir dos limites configurados no painel. */
function features(l: PlanLimits): { text: string; included: boolean }[] {
  return [
    { text: "Agenda, prontuário e documentos no padrão CFP", included: true },
    { text: "Agendamento online e sala do Meet", included: true },
    {
      text:
        l.maxPatients === null
          ? "Pacientes sem limite"
          : `Até ${l.maxPatients} pacientes ativos`,
      included: true,
    },
    {
      text: count(l.maxProfessionals, "profissional", "profissionais"),
      included: true,
    },
    {
      text: count(
        l.maxReceptionists,
        "pessoa na recepção",
        "pessoas na recepção",
        "Sem recepção",
      ),
      included: l.maxReceptionists !== 0,
    },
    {
      text:
        l.dailyPaymentLinks === null
          ? "Cobrança por link sem limite"
          : l.dailyPaymentLinks === 0
            ? "Sem cobrança por link"
            : `${l.dailyPaymentLinks} cobranças por link por dia`,
      included: l.dailyPaymentLinks !== 0,
    },
    { text: "Lembretes por WhatsApp", included: l.reminders },
  ];
}

const BR_DATE = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Assinatura do sistema: plano atual e pagamento pelo Mercado Pago (o plano é ativado sozinho). */
export function SubscriptionPage() {
  const [cycle, setCycle] = useState<BillingCycle>("MONTHLY");
  const { data, isLoading } = useQuery({
    queryKey: ["billing"],
    queryFn: () => api.get<BillingStatus>("/billing"),
    // Voltando do Mercado Pago, o aviso de pagamento pode levar alguns segundos.
    refetchInterval: 15_000,
  });
  const checkout = useMutation({
    mutationFn: (body: {
      plan: "PROFESSIONAL" | "CLINIC";
      cycle: BillingCycle;
      method: "PIX" | "CARD";
    }) => api.post<{ url: string }>("/billing/checkout", body),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (error) =>
      toast.error(
        error instanceof ApiError
          ? error.message
          : "Não foi possível abrir o pagamento",
      ),
  });

  if (isLoading || !data) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner className="size-7 text-brand-600" />
      </div>
    );
  }

  const monthly = (plan: "PROFESSIONAL" | "CLINIC") =>
    data.options.find((o) => o.plan === plan && o.cycle === "MONTHLY")!;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Assinatura"
        description="Seu plano do sistema e os pagamentos feitos."
      />

      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="text-sm text-slate-500">Plano atual</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            {PLAN_LABEL[data.plan]}
            {data.cycle && (
              <span className="ml-2 text-base font-normal text-slate-500">
                ({CYCLE_LABEL[data.cycle].toLowerCase()})
              </span>
            )}
          </p>
          {data.expiresAt && !data.trialEndsAt && (
            <p className="mt-1 text-sm text-slate-600">
              Válido até {BR_DATE(data.expiresAt)}. Renove antes para não perder
              dias: o novo período soma ao atual.
            </p>
          )}
          {data.expiredPlan && (
            <p className="mt-1 text-sm text-amber-700">
              O plano {PLAN_LABEL[data.expiredPlan]} venceu. Renove para
              continuar com ele.
            </p>
          )}
        </div>
        <div
          className="inline-flex rounded-xl bg-slate-100 p-1"
          role="group"
          aria-label="Ciclo de cobrança"
        >
          {(["MONTHLY", "ANNUAL"] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCycle(c)}
              className={clsx(
                "rounded-lg px-4 py-1.5 text-sm font-medium",
                cycle === c
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500",
              )}
            >
              {CYCLE_LABEL[c]}
            </button>
          ))}
        </div>
      </Card>

      {data.trialEndsAt && (
        <Card className="flex items-start gap-3 border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
          <Sparkles className="mt-0.5 size-4 shrink-0" />
          <p>
            Você está no teste grátis do plano Profissional até{" "}
            {BR_DATE(data.trialEndsAt)}. Depois a conta passa ao Gratuito, sem
            perder nada do que já cadastrou: só fica limitado o que for novo.
          </p>
        </Card>
      )}

      <Usage data={data} />

      {!data.available && (
        <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          A assinatura online ainda não está disponível. Fale com o suporte.
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card
          className={clsx(
            "flex flex-col p-6",
            data.plan === "FREE" && "ring-2 ring-brand-500",
          )}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-slate-900">Gratuito</h3>
            {data.plan === "FREE" && (
              <Badge className="bg-brand-50 text-brand-700">seu plano</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">{PLAN_TEXT.FREE}</p>
          <p className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">
            R$ 0
          </p>
          <FeatureList limits={data.planLimits.FREE} />
        </Card>
        {(["PROFESSIONAL", "CLINIC"] as const).map((plan) => {
          const option = data.options.find(
            (o) => o.plan === plan && o.cycle === cycle,
          )!;
          const current = data.plan === plan;
          const savings =
            cycle === "ANNUAL"
              ? monthly(plan).baseCents * 12 - option.baseCents
              : 0;
          const busy = checkout.isPending && checkout.variables?.plan === plan;
          return (
            <Card
              key={plan}
              className={clsx(
                "flex flex-col p-6",
                current && "ring-2 ring-brand-500",
              )}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-slate-900">
                  {PLAN_LABEL[plan]}
                </h3>
                {current && (
                  <Badge className="bg-brand-50 text-brand-700">
                    seu plano
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-sm text-slate-500">{PLAN_TEXT[plan]}</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">
                {formatMoney(option.baseCents)}
                <span className="text-base font-normal text-slate-500">
                  /{cycle === "ANNUAL" ? "ano" : "mês"}
                </span>
              </p>
              {savings > 0 && (
                <p className="text-sm text-emerald-700">
                  Economia de {formatMoney(savings)} em relação ao mensal
                </p>
              )}
              <FeatureList limits={data.planLimits[plan]} />
              <div className="mt-6 grid gap-2 sm:grid-cols-2">
                <Button
                  disabled={!data.available || checkout.isPending}
                  loading={busy && checkout.variables?.method === "PIX"}
                  onClick={() =>
                    checkout.mutate({ plan, cycle, method: "PIX" })
                  }
                >
                  <QrCode className="size-4" /> PIX{" "}
                  {data.passFees && formatMoney(option.pixCents)}
                </Button>
                <Button
                  variant="secondary"
                  disabled={!data.available || checkout.isPending}
                  loading={busy && checkout.variables?.method === "CARD"}
                  onClick={() =>
                    checkout.mutate({ plan, cycle, method: "CARD" })
                  }
                >
                  <CreditCard className="size-4" /> Cartão{" "}
                  {data.passFees && formatMoney(option.cardCents)}
                </Button>
              </div>
              {data.passFees && (
                <p className="mt-2 text-xs text-slate-500">
                  O valor no PIX e no cartão inclui a taxa do Mercado Pago.
                </p>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="p-5">
        <h3 className="font-semibold text-slate-900">Pagamentos</h3>
        {data.history.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            Nenhum pagamento ainda. Depois de pagar, o plano é ativado em
            instantes e aparece aqui.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {data.history.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <span>
                  {PLAN_LABEL[h.plan]} {CYCLE_LABEL[h.cycle].toLowerCase()} ·{" "}
                  {BR_DATE(h.periodStart)} a {BR_DATE(h.periodEnd)}
                </span>
                <span className="text-slate-600">
                  {formatMoney(h.paidCents)}{" "}
                  {h.method ? `· ${METHOD_LABEL[h.method]}` : ""} · pago em{" "}
                  {BR_DATE(h.paidAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function FeatureList({ limits }: { limits: PlanLimits }) {
  return (
    <ul className="mt-4 flex-1 space-y-2 text-sm">
      {features(limits).map((f) => (
        <li
          key={f.text}
          className={clsx(
            "flex items-start gap-2",
            f.included ? "text-slate-600" : "text-slate-400",
          )}
        >
          {f.included ? (
            <Check className="mt-0.5 size-4 shrink-0 text-brand-600" />
          ) : (
            <Minus className="mt-0.5 size-4 shrink-0" />
          )}{" "}
          {f.text}
        </li>
      ))}
    </ul>
  );
}

/** Uso atual da clínica frente aos limites do plano em vigor. */
function Usage({ data }: { data: BillingStatus }) {
  const l = data.usage.limits;
  const items = [
    {
      label: "Pacientes ativos",
      used: data.usage.patients,
      max: l.maxPatients,
    },
    {
      label: "Profissionais",
      used: data.usage.professionals,
      max: l.maxProfessionals,
    },
    {
      label: "Recepção",
      used: data.usage.receptionists,
      max: l.maxReceptionists,
    },
  ];
  return (
    <Card className="p-5">
      <h3 className="font-semibold text-slate-900">Uso do plano</h3>
      <div className="mt-4 grid gap-4 text-sm sm:grid-cols-4">
        {items.map((i) => (
          <div key={i.label}>
            <p className="text-slate-500">{i.label}</p>
            <p
              className={clsx(
                "mt-1 text-xl font-semibold tabular-nums",
                i.max !== null && i.used >= i.max
                  ? "text-amber-700"
                  : "text-slate-900",
              )}
            >
              {i.used}
              <span className="text-sm font-normal text-slate-500">
                {" "}
                / {i.max === null ? "sem limite" : i.max}
              </span>
            </p>
          </div>
        ))}
        <div>
          <p className="text-slate-500">Cobranças por link hoje</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {data.usage.paymentLinksLeftToday === null ? (
              <span className="text-base font-normal text-slate-500">
                sem limite
              </span>
            ) : (
              <>
                {data.usage.paymentLinksLeftToday}
                <span className="text-sm font-normal text-slate-500">
                  {" "}
                  restantes de {l.dailyPaymentLinks}
                </span>
              </>
            )}
          </p>
        </div>
      </div>
      <p className="mt-4 text-xs text-slate-500">
        Os limites só valem para cadastros novos. Pacientes arquivados não
        contam.
      </p>
    </Card>
  );
}
