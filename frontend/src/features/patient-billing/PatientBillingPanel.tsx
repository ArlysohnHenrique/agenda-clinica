import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { format } from 'date-fns';
import { CalendarClock, Copy, CreditCard, Package, Plus, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, EmptyState } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { showSendResult } from '@/features/whatsapp/sendResult';
import { api, ApiError } from '@/lib/api';
import { centsToInput, formatMoney, METHOD_LABEL, parseMoney } from '@/lib/format';
import { queryKeys, usePatientBilling, useTeam } from '@/lib/queries';
import type { BillingMode, Charge, PatientBilling, PaymentMethod, SessionPackage } from '@/types';

const MODES: { id: BillingMode; label: string; hint: string }[] = [
  { id: 'PER_SESSION', label: 'Por sessão', hint: 'Cada sessão é cobrada sozinha (botão Cobrar no agendamento).' },
  { id: 'MONTHLY', label: 'Mensalidade', hint: 'No dia escolhido, o sistema manda pelo WhatsApp a cobrança das sessões marcadas no mês.' },
  { id: 'PACKAGE', label: 'Pacote', hint: 'O paciente paga antes um pacote de sessões. Na última sessão, o sistema cobra um pacote novo.' },
];

const STATUS: Record<Charge['status'], { label: string; className: string }> = {
  PENDING: { label: 'Aguardando pagamento', className: 'bg-amber-100 text-amber-800' },
  PAID: { label: 'Pago', className: 'bg-emerald-100 text-emerald-700' },
  CANCELED: { label: 'Cancelada', className: 'bg-slate-100 text-slate-600' },
  EXPIRED: { label: 'Link vencido', className: 'bg-slate-100 text-slate-600' },
};

const errorMessage = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);
const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast.success('Link copiado'));
const ymdLabel = (ymd: string) => ymd.split('-').reverse().join('/');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Aba Cobrança da ficha do paciente: valor da sessão, mensalidade e pacotes. */
export function PatientBillingPanel({ patientId }: { patientId: string }) {
  const { data, isLoading } = usePatientBilling(patientId);
  if (isLoading) return <Spinner className="mx-auto size-6 text-brand-600" />;
  if (!data) return <EmptyState icon={Wallet} title="Não foi possível carregar a cobrança" />;
  return <BillingContent patientId={patientId} billing={data} />;
}

function BillingContent({ patientId, billing }: { patientId: string; billing: PatientBilling }) {
  const queryClient = useQueryClient();
  const { hasRole } = useAuth();
  const canRegister = hasRole('ADMIN', 'RECEPTIONIST');
  const [packageOpen, setPackageOpen] = useState(false);
  const [registering, setRegistering] = useState<RegisterTarget | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.patientBilling(patientId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
    void queryClient.invalidateQueries({ queryKey: queryKeys.financeAll });
    // Lista de pacientes (busca do agendamento) e ficha: o valor da sessão e a forma de cobrança mudaram.
    void queryClient.invalidateQueries({ queryKey: queryKeys.patientsAll });
  };

  const sendResult = (charge: Charge) =>
    showSendResult(charge.whatsapp, {
      success: 'Cobrança enviada pelo WhatsApp',
      description: `${charge.title ?? 'Cobrança'}: ${formatMoney(charge.baseCents)}`,
      failure: 'A cobrança foi criada, mas não saiu pelo WhatsApp',
      copy: { label: 'Copiar link', text: charge.url },
    });

  const monthly = useMutation({
    mutationFn: () => api.post<Charge>(`/patients/${patientId}/monthly-charge`),
    onSuccess: (charge) => {
      sendResult(charge);
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível cobrar a mensalidade')),
  });

  const chargePackage = useMutation({
    mutationFn: (packageId: string) => api.post<Charge>(`/packages/${packageId}/charge`),
    onSuccess: (charge) => {
      sendResult(charge);
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível cobrar o pacote')),
  });

  const cancelPackage = useMutation({
    mutationFn: (packageId: string) => api.post(`/packages/${packageId}/cancel`),
    onSuccess: () => {
      toast.success('Pacote cancelado');
      refresh();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível cancelar o pacote')),
  });

  const activePackages = billing.packages.filter((p) => !p.canceledAt);

  return (
    <div className="space-y-8">
      <SettingsForm patientId={patientId} billing={billing} onSaved={refresh} />

      {!billing.paymentsEnabled && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          Para mandar cobranças por link (PIX ou cartão), conecte o Mercado Pago em{' '}
          {hasRole('ADMIN') ? (
            <Link to="/configuracoes?aba=pagamentos" className="font-medium underline">
              Configurações → Pagamentos
            </Link>
          ) : (
            'Configurações → Pagamentos (administrador)'
          )}
          . Sem isso, os pacotes funcionam e o pagamento é registrado à mão.
        </p>
      )}

      {billing.billingMode === 'MONTHLY' && (
        <section>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CalendarClock className="size-4 text-brand-600" /> Mensalidade
          </h3>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
            <div className="text-sm text-slate-600">
              {billing.nextMonthly ? (
                <>
                  Próxima cobrança: <strong className="text-slate-900">{ymdLabel(billing.nextMonthly.date)}</strong>, a partir das 9h.
                  <br />
                  Sessões do mês ainda não cobradas:{' '}
                  <strong className="text-slate-900">
                    {billing.nextMonthly.sessions} · {formatMoney(billing.nextMonthly.totalCents)}
                  </strong>
                </>
              ) : (
                'Escolha o dia da mensalidade acima.'
              )}
            </div>
            <Button size="sm" onClick={() => monthly.mutate()} loading={monthly.isPending} disabled={!billing.paymentsEnabled}>
              <CreditCard className="size-4" /> Cobrar mensalidade agora
            </Button>
          </div>
        </section>
      )}

      {(billing.billingMode === 'PACKAGE' || billing.packages.length > 0) && (
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Package className="size-4 text-brand-600" /> Pacotes
            </h3>
            <Button size="sm" variant="secondary" onClick={() => setPackageOpen(true)}>
              <Plus className="size-4" /> Novo pacote
            </Button>
          </div>
          {billing.packages.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhum pacote ainda. Crie o primeiro: as sessões marcadas entram nele sozinhas.</p>
          ) : (
            <ul className="space-y-3">
              {billing.packages.map((p) => (
                <PackageItem
                  key={p.id}
                  pkg={p}
                  canRegister={canRegister}
                  paymentsEnabled={billing.paymentsEnabled}
                  charging={chargePackage.isPending && chargePackage.variables === p.id}
                  onCharge={() => chargePackage.mutate(p.id)}
                  onRegister={() =>
                    setRegistering({
                      title: `Pacote de ${p.sessions} sessões`,
                      amountCents: p.priceCents,
                      path: `/packages/${p.id}/register`,
                      hadLink: p.charge?.status === 'PENDING',
                    })
                  }
                  onCancel={() =>
                    window.confirm('Cancelar este pacote? As sessões que ainda não aconteceram deixam de ser cobertas por ele.') && cancelPackage.mutate(p.id)
                  }
                />
              ))}
            </ul>
          )}
          {billing.billingMode !== 'PACKAGE' && activePackages.length > 0 && (
            <p className="mt-2 text-xs text-slate-500">A forma de cobrança não é mais "Pacote": sessões novas não entram nos pacotes.</p>
          )}
        </section>
      )}

      {billing.charges.length > 0 && (
        <section>
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Cobranças enviadas</h3>
          <ul className="divide-y divide-slate-100">
            {billing.charges.map((c) => (
              <ChargeRow
                key={c.id}
                charge={c}
                canRegister={canRegister}
                onRegister={() => setRegistering({ title: c.title ?? 'Cobrança', amountCents: c.baseCents, path: `/charges/${c.id}/register`, hadLink: true })}
              />
            ))}
          </ul>
        </section>
      )}

      {/* Montada a cada abertura: os valores sugeridos partem dos dados atuais do paciente. */}
      {packageOpen && (
        <PackageModal open patientId={patientId} billing={billing} onClose={() => setPackageOpen(false)} onCreated={refresh} sendResult={sendResult} />
      )}
      <RegisterModal target={registering} onClose={() => setRegistering(null)} onDone={refresh} />
    </div>
  );
}

function SettingsForm({ patientId, billing, onSaved }: { patientId: string; billing: PatientBilling; onSaved: () => void }) {
  const [price, setPrice] = useState(centsToInput(billing.sessionPriceCents));
  const [mode, setMode] = useState<BillingMode>(billing.billingMode);
  const [day, setDay] = useState(String(billing.billingDay ?? 5));
  const priceCents = price.trim() ? parseMoney(price) : null;
  const priceError = price.trim() && priceCents === null ? 'Valor inválido' : undefined;
  const changed = priceCents !== billing.sessionPriceCents || mode !== billing.billingMode || (mode === 'MONTHLY' && Number(day) !== billing.billingDay);

  const save = useMutation({
    mutationFn: () =>
      api.put<PatientBilling>(`/patients/${patientId}/billing`, {
        sessionPriceCents: priceCents,
        billingMode: mode,
        ...(mode === 'MONTHLY' && { billingDay: Number(day) }),
      }),
    onSuccess: () => {
      toast.success('Cobrança do paciente atualizada');
      onSaved();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível salvar')),
  });

  return (
    <section className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Valor da sessão (R$)"
          inputMode="decimal"
          placeholder="150,00"
          value={price}
          error={priceError}
          hint="Preenche o valor ao agendar este paciente."
          onChange={(e) => setPrice(e.target.value)}
        />
        {mode === 'MONTHLY' && (
          <Select label="Dia da cobrança" value={day} onChange={(e) => setDay(e.target.value)} hint="Todo mês, a partir das 9h.">
            {Array.from({ length: 28 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                Dia {i + 1}
              </option>
            ))}
          </Select>
        )}
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-slate-700">Como este paciente paga</p>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Como este paciente paga">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => setMode(m.id)}
              className={clsx(
                'rounded-xl px-3 py-2.5 text-left text-sm',
                mode === m.id
                  ? 'border-2 border-brand-500 bg-brand-50 text-brand-800'
                  : 'border border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50',
              )}
            >
              <span className="block font-semibold">{m.label}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{m.hint}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={() => save.mutate()} loading={save.isPending} disabled={!changed || !!priceError}>
          Salvar
        </Button>
      </div>
    </section>
  );
}

function PackageItem({
  pkg,
  canRegister,
  paymentsEnabled,
  charging,
  onCharge,
  onRegister,
  onCancel,
}: {
  pkg: SessionPackage;
  canRegister: boolean;
  paymentsEnabled: boolean;
  charging: boolean;
  onCharge: () => void;
  onRegister: () => void;
  onCancel: () => void;
}) {
  const pending = pkg.charge?.status === 'PENDING';
  const badge = pkg.canceledAt
    ? { label: 'Cancelado', className: 'bg-slate-100 text-slate-600' }
    : pkg.paidAt
      ? { label: 'Pago', className: 'bg-emerald-100 text-emerald-700' }
      : { label: 'A pagar', className: 'bg-amber-100 text-amber-800' };
  return (
    <li className={clsx('rounded-xl border border-slate-200 p-4', pkg.canceledAt && 'opacity-60')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium text-slate-900">
            Pacote de {pkg.sessions} sessões · {formatMoney(pkg.priceCents)}
          </p>
          <p className="text-xs text-slate-500">
            {pkg.professional.name} · criado em {format(new Date(pkg.createdAt), 'dd/MM/yyyy')}
            {pkg.renewedAt && ' · já renovado'}
            {!pkg.autoRenew && !pkg.canceledAt && ' · sem renovação automática'}
          </p>
        </div>
        <Badge className={badge.className}>{badge.label}</Badge>
      </div>
      <div className="mt-3">
        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, (pkg.used / pkg.sessions) * 100)}%` }} />
        </div>
        <p className="mt-1.5 text-xs text-slate-600">
          {pkg.used} de {pkg.sessions} {pkg.sessions === 1 ? 'usada' : 'usadas'} · {plural(pkg.scheduled - pkg.used, 'marcada', 'marcadas')} ·{' '}
          {plural(Math.max(0, pkg.sessions - pkg.scheduled), 'livre', 'livres')}
        </p>
      </div>
      {!pkg.canceledAt && (
        <div className="mt-3 flex flex-wrap gap-2">
          {!pkg.paidAt && paymentsEnabled && (
            <Button size="sm" onClick={onCharge} loading={charging}>
              <CreditCard className="size-4" /> {pending ? 'Enviar a cobrança de novo' : 'Cobrar pelo WhatsApp'}
            </Button>
          )}
          {pending && pkg.charge && (
            <Button size="sm" variant="secondary" onClick={() => copy(pkg.charge!.url)}>
              <Copy className="size-4" /> Copiar link
            </Button>
          )}
          {!pkg.paidAt && canRegister && (
            <Button size="sm" variant="secondary" onClick={onRegister}>
              <Wallet className="size-4" /> Registrar pagamento
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onCancel}>
            <X className="size-4" /> Cancelar pacote
          </Button>
        </div>
      )}
    </li>
  );
}

function ChargeRow({ charge, canRegister, onRegister }: { charge: Charge; canRegister: boolean; onRegister: () => void }) {
  const status = STATUS[charge.status];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <span className="w-20 shrink-0 text-sm tabular-nums text-slate-500">{format(new Date(charge.createdAt), 'dd/MM/yyyy')}</span>
      <span className="min-w-0 flex-1 text-sm text-slate-700">
        {charge.title}
        {charge.kind === 'MONTHLY' && ` · ${charge.sessions} ${charge.sessions === 1 ? 'sessão' : 'sessões'}`}
        <span className="font-medium text-slate-900"> · {formatMoney(charge.baseCents)}</span>
      </span>
      <Badge className={status.className}>{status.label}</Badge>
      {charge.status === 'PENDING' && (
        <span className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => copy(charge.url)} title="Copiar link" aria-label="Copiar link">
            <Copy className="size-4" />
          </Button>
          {canRegister && (
            <Button size="sm" variant="ghost" onClick={onRegister}>
              Registrar pagamento
            </Button>
          )}
        </span>
      )}
    </li>
  );
}

function PackageModal({
  open,
  patientId,
  billing,
  onClose,
  onCreated,
  sendResult,
}: {
  open: boolean;
  patientId: string;
  billing: PatientBilling;
  onClose: () => void;
  onCreated: () => void;
  sendResult: (charge: Charge) => void;
}) {
  const { user, hasRole } = useAuth();
  const { data: team = [] } = useTeam();
  const professionals = team.filter((m) => m.active && (m.role === 'PROFESSIONAL' || m.role === 'ADMIN'));
  const isProfessional = hasRole('PROFESSIONAL');
  const last = billing.packages[0];
  const [professionalId, setProfessionalId] = useState(last?.professional.id ?? (isProfessional ? (user?.id ?? '') : ''));
  const [sessions, setSessions] = useState(String(last?.sessions ?? 4));
  const suggested = (n: number) => (billing.sessionPriceCents ? centsToInput(billing.sessionPriceCents * n) : '');
  const [price, setPrice] = useState(last ? centsToInput(last.priceCents) : suggested(4));
  const [autoRenew, setAutoRenew] = useState(true);
  const [sendCharge, setSendCharge] = useState(billing.paymentsEnabled);

  const count = Number(sessions);
  const priceCents = parseMoney(price);
  const chosenProfessional = isProfessional ? user?.id : professionalId || (professionals.length === 1 ? professionals[0].id : '');
  const valid = Number.isInteger(count) && count >= 1 && count <= 52 && !!priceCents && priceCents >= 100 && !!chosenProfessional;

  const create = useMutation({
    mutationFn: () =>
      api.post<{ package: { id: string }; charge: Charge | null }>(`/patients/${patientId}/packages`, {
        professionalId: chosenProfessional,
        sessions: count,
        priceCents,
        autoRenew,
        sendCharge: sendCharge && billing.paymentsEnabled,
      }),
    onSuccess: ({ charge }) => {
      if (charge) sendResult(charge);
      else toast.success('Pacote criado');
      onCreated();
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível criar o pacote')),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Novo pacote de sessões"
      description="As sessões marcadas deste paciente com o profissional entram no pacote, em ordem."
    >
      <div className="space-y-4">
        {!isProfessional && professionals.length > 1 && (
          <Select label="Profissional" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)}>
            <option value="">Escolha…</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Sessões"
            type="number"
            min={1}
            max={52}
            value={sessions}
            onChange={(e) => {
              setSessions(e.target.value);
              const n = Number(e.target.value);
              if (!last && Number.isInteger(n) && n > 0) setPrice(suggested(n));
            }}
          />
          <Input
            label="Valor do pacote (R$)"
            inputMode="decimal"
            placeholder="560,00"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            hint={billing.sessionPriceCents && count > 0 ? `Sem desconto: ${formatMoney(billing.sessionPriceCents * count)}` : undefined}
          />
        </div>
        <Checkbox
          label="Renovar sozinho na última sessão"
          hint="Quando a última sessão do pacote acontecer, o sistema cria um pacote igual e manda a cobrança pelo WhatsApp."
          checked={autoRenew}
          onChange={(e) => setAutoRenew(e.target.checked)}
        />
        {billing.paymentsEnabled && (
          <Checkbox
            label="Enviar a cobrança agora pelo WhatsApp"
            hint="O paciente recebe o link para pagar por PIX ou cartão. O pagamento entra sozinho no financeiro."
            checked={sendCharge}
            onChange={(e) => setSendCharge(e.target.checked)}
          />
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!valid}>
            Criar pacote
          </Button>
        </div>
      </div>
    </Modal>
  );
}

const MANUAL_METHODS: PaymentMethod[] = ['PIX', 'CASH', 'BANK_TRANSFER', 'CREDIT_CARD', 'DEBIT_CARD', 'OTHER'];

/** O que vai ser registrado como pago: uma cobrança enviada ou um pacote (com ou sem link). */
interface RegisterTarget {
  title: string;
  amountCents: number;
  path: string;
  hadLink: boolean;
}

function RegisterModal({ target, onClose, onDone }: { target: RegisterTarget | null; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<PaymentMethod>('PIX');
  const register = useMutation({
    mutationFn: () => api.post<Charge>(target!.path, { method }),
    onSuccess: () => {
      toast.success('Pagamento registrado no financeiro');
      onDone();
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível registrar')),
  });
  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title="Registrar pagamento"
      description={target ? `${target.title} · ${formatMoney(target.amountCents)}.${target.hadLink ? ' O link enviado deixa de valer.' : ''}` : undefined}
    >
      <div className="space-y-4">
        <Select label="Forma de pagamento" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          {MANUAL_METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_LABEL[m]}
            </option>
          ))}
        </Select>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button onClick={() => register.mutate()} loading={register.isPending}>
            Registrar
          </Button>
        </div>
      </div>
    </Modal>
  );
}
