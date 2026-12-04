import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CreditCard, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input } from '@/components/ui/Field';
import { Badge, Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { queryKeys, usePaymentSettings } from '@/lib/queries';
import type { PaymentSettings } from '@/types';
import { grossUp } from './fees';

const EXAMPLE_CENTS = 20000;

/** Mensagens da volta da autorização no Mercado Pago (?mercadopago=... no endereço). */
const RESULT_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  conectado: { ok: true, text: 'Conta do Mercado Pago conectada. Já dá para cobrar os atendimentos pelo link.' },
  cancelado: { ok: false, text: 'Conexão com o Mercado Pago cancelada.' },
  erro: { ok: false, text: 'Não foi possível conectar a conta do Mercado Pago. Tente de novo.' },
};

/** Clínica → Pagamentos online: conecta a conta do Mercado Pago e define o repasse da taxa. */
export function PaymentSettingsCard() {
  const queryClient = useQueryClient();
  const { data: settings } = usePaymentSettings();
  const [accessToken, setAccessToken] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [passFees, setPassFees] = useState(true);
  const [pixFee, setPixFee] = useState('');
  const [cardFee, setCardFee] = useState('');
  const [params, setParams] = useSearchParams();

  // Volta da autorização no Mercado Pago: mostra o resultado e limpa o endereço.
  const result = params.get('mercadopago');
  useEffect(() => {
    if (!result) return;
    const message = RESULT_MESSAGES[result] ?? RESULT_MESSAGES.erro;
    if (message.ok) toast.success(message.text);
    else toast.error(message.text);
    void queryClient.invalidateQueries({ queryKey: queryKeys.paymentSettings });
    params.delete('mercadopago');
    setParams(params, { replace: true });
  }, [result, params, setParams, queryClient]);

  useEffect(() => {
    if (!settings) return;
    setPassFees(settings.passFees);
    setPixFee(String(settings.pixFeePercent).replace('.', ','));
    setCardFee(String(settings.cardFeePercent).replace('.', ','));
  }, [settings]);

  const onSaved = (data: PaymentSettings, message: string) => {
    queryClient.setQueryData(queryKeys.paymentSettings, data);
    setAccessToken('');
    setWebhookSecret('');
    toast.success(message);
  };
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar');

  const save = useMutation({
    mutationFn: () =>
      api.patch<PaymentSettings>('/clinic/payments', {
        ...(accessToken.trim() && { accessToken: accessToken.trim() }),
        ...(webhookSecret.trim() && { webhookSecret: webhookSecret.trim() }),
        passFees,
        pixFeePercent: percent(pixFee),
        cardFeePercent: percent(cardFee),
      }),
    onSuccess: (data) => onSaved(data, accessToken.trim() ? 'Conta do Mercado Pago conectada' : 'Pagamentos salvos'),
    onError,
  });
  const connect = useMutation({
    mutationFn: () => api.post<{ url: string }>('/mercadopago/connect'),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível iniciar a conexão'),
  });
  const disconnect = useMutation({
    mutationFn: () => api.delete<PaymentSettings>('/clinic/payments'),
    onSuccess: (data) => onSaved(data, 'Conta do Mercado Pago desconectada'),
    onError,
  });

  if (!settings) return null;
  const pixBps = Math.round((percent(pixFee) ?? 0) * 100);
  const cardBps = Math.round((percent(cardFee) ?? 0) * 100);
  const feesValid = percent(pixFee) !== undefined && percent(cardFee) !== undefined;

  const tokenFields = (
    <>
      <Input
        label={settings.configured ? 'Trocar Access Token' : 'Access Token'}
        type="password"
        autoComplete="off"
        placeholder={settings.configured ? '•••••••• (guardado com criptografia)' : 'APP_USR-...'}
        value={accessToken}
        onChange={(e) => setAccessToken(e.target.value)}
      />
      <Input
        label="Assinatura secreta dos Webhooks (opcional)"
        type="password"
        autoComplete="off"
        placeholder={settings.webhookSecretSet ? '•••••••• (guardada)' : ''}
        value={webhookSecret}
        onChange={(e) => setWebhookSecret(e.target.value)}
      />
    </>
  );

  return (
    <Card className="p-6 lg:col-span-2">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <CreditCard className="size-4 text-brand-600" /> Pagamentos online (PIX e cartão)
        </h2>
        <div className="flex gap-2">
          {settings.testMode && <Badge className="bg-amber-100 text-amber-800">Modo de teste</Badge>}
          <Badge className={settings.configured ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}>
            {settings.configured ? `Conectado: ${settings.accountName ?? 'Mercado Pago'}` : 'Desconectado'}
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div className="space-y-3 text-sm text-slate-600">
          <p>
            Envie ao paciente um link para pagar o atendimento por <strong>PIX</strong> ou <strong>cartão</strong>. Quando o pagamento é aprovado, o sistema
            lança a receita no financeiro e o atendimento passa de <em>A receber</em> para <em>Pago</em> sozinho.
          </p>
          <p>O dinheiro cai direto na conta do Mercado Pago da clínica.</p>
          {settings.oauthAvailable ? (
            <p>
              Para conectar, clique em <strong>Conectar com Mercado Pago</strong>, entre na conta da clínica e autorize. A conexão é renovada sozinha, sem
              precisar copiar nenhuma credencial.
            </p>
          ) : (
            <ManualSteps />
          )}
        </div>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {settings.configured ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm text-slate-700">
              <span>
                Conectado como <span className="font-medium">{settings.accountName ?? 'conta do Mercado Pago'}</span>
                {settings.connectedVia === 'oauth' && <span className="block text-xs text-slate-500">Renovação automática da conexão</span>}
                {settings.connectedVia === 'manual' && settings.oauthAvailable && (
                  <span className="block text-xs text-slate-500">Pelo Access Token. Conecte pelo botão para não precisar copiar credenciais.</span>
                )}
              </span>
              <span className="flex flex-wrap gap-2">
                {settings.oauthAvailable && settings.connectedVia === 'manual' && (
                  <Button type="button" loading={connect.isPending} onClick={() => connect.mutate()}>
                    Conectar com Mercado Pago
                  </Button>
                )}
                <Button type="button" variant="secondary" loading={disconnect.isPending} onClick={() => disconnect.mutate()}>
                  Desconectar
                </Button>
              </span>
            </div>
          ) : (
            settings.oauthAvailable && (
              <Button type="button" className="w-full sm:w-auto" loading={connect.isPending} onClick={() => connect.mutate()}>
                Conectar com Mercado Pago
              </Button>
            )
          )}
          {settings.oauthAvailable ? (
            settings.connectedVia !== 'oauth' && (
              <details className="rounded-xl border border-slate-200 p-3 text-sm">
                <summary className="cursor-pointer font-medium text-slate-700">Avançado: colar o Access Token</summary>
                <div className="mt-3 space-y-3">
                  <ManualSteps />
                  {tokenFields}
                </div>
              </details>
            )
          ) : (
            tokenFields
          )}
          <Checkbox label="Repassar a taxa do Mercado Pago ao paciente" checked={passFees} onChange={(e) => setPassFees(e.target.checked)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Taxa do PIX (%)" inputMode="decimal" value={pixFee} onChange={(e) => setPixFee(e.target.value)} error={percent(pixFee) === undefined ? 'De 0 a 20' : undefined} />
            <Input label="Taxa do cartão (%)" inputMode="decimal" value={cardFee} onChange={(e) => setCardFee(e.target.value)} error={percent(cardFee) === undefined ? 'De 0 a 20' : undefined} />
          </div>
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            Exemplo, consulta de {formatMoney(EXAMPLE_CENTS)}:{' '}
            {passFees ? (
              <>
                o paciente paga <strong>{formatMoney(grossUp(EXAMPLE_CENTS, pixBps))}</strong> no PIX ou <strong>{formatMoney(grossUp(EXAMPLE_CENTS, cardBps))}</strong> no
                cartão, e a clínica recebe {formatMoney(EXAMPLE_CENTS)}.
              </>
            ) : (
              <>
                o paciente paga {formatMoney(EXAMPLE_CENTS)} e a clínica recebe cerca de <strong>{formatMoney(EXAMPLE_CENTS - Math.round((EXAMPLE_CENTS * pixBps) / 10_000))}</strong> no PIX
                ou <strong>{formatMoney(EXAMPLE_CENTS - Math.round((EXAMPLE_CENTS * cardBps) / 10_000))}</strong> no cartão.
              </>
            )}{' '}
            Confira as taxas da sua conta no Mercado Pago (no cartão dependem do prazo de recebimento escolhido).
          </p>
          <Button type="submit" loading={save.isPending} disabled={!feesValid}>
            {accessToken.trim() ? 'Salvar e conectar' : 'Salvar'}
          </Button>
        </form>
      </div>
    </Card>
  );
}

/** Passo a passo para quem conecta colando o Access Token da própria aplicação. */
function ManualSteps() {
  return (
    <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
      <li>
        Entre no{' '}
        <a href="https://www.mercadopago.com.br/developers/panel/app" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">
          painel de desenvolvedor do Mercado Pago <ExternalLink className="size-3" />
        </a>{' '}
        e crie uma aplicação (tipo “Pagamentos online”, Checkout Pro).
      </li>
      <li>
        Em <strong>Credenciais de produção</strong>, copie o <strong>Access Token</strong> (começa com APP_USR-). Para experimentar sem dinheiro de verdade, use o das
        credenciais de teste.
      </li>
      <li>
        Opcional (mais seguro): em <strong>Webhooks</strong>, copie a <strong>assinatura secreta</strong> e cole abaixo.
      </li>
    </ol>
  );
}

/** "4,98" → 4.98 (undefined se inválido). */
function percent(text: string): number | undefined {
  const value = Number(text.replace(',', '.').trim());
  if (!text.trim() || !Number.isFinite(value) || value < 0 || value > 20) return undefined;
  return Math.round(value * 100) / 100;
}
