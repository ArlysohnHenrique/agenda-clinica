import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Chamadas à API do Mercado Pago (Checkout Pro). Sem SDK: só fetch, para manter as dependências enxutas.
 * Documentação: https://www.mercadopago.com.br/developers/pt/reference
 */
const API = 'https://api.mercadopago.com';

export type FetchFn = typeof fetch;

export class MercadoPagoError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface MpAccount {
  id: number;
  nickname?: string;
  email?: string;
}

export interface MpPreferenceInput {
  /** Nome na fatura do cartão (padrão: CONSULTA). */
  statementDescriptor?: string;
  title: string;
  amountCents: number;
  method: 'PIX' | 'CARD';
  externalReference: string;
  notificationUrl: string;
  backUrl: string;
  expiresAt: Date;
}

export interface MpPayment {
  id: number;
  status: string; // approved, pending, in_process, rejected, refunded, cancelled, charged_back
  external_reference: string | null;
  transaction_amount: number;
  /** Quanto já foi devolvido; reembolso parcial deixa o status em approved. */
  transaction_amount_refunded?: number;
  payment_type_id: string; // bank_transfer (PIX), credit_card, debit_card, account_money...
  payment_method_id?: string;
  fee_details?: { amount: number; type?: string }[];
}

async function call<T>(fetchFn: FetchFn, token: string, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetchFn(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new MercadoPagoError('Não foi possível falar com o Mercado Pago. Tente de novo em instantes.', 503);
  }
  if (res.status === 401 || res.status === 403) {
    throw new MercadoPagoError('O Mercado Pago recusou a credencial da clínica. Confira o Access Token em Clínica → Pagamentos.', res.status);
  }
  if (!res.ok) throw new MercadoPagoError(`O Mercado Pago respondeu com erro (${res.status}).`, res.status);
  return (await res.json()) as T;
}

/** Valida a credencial e devolve a conta dona dela. */
export function getAccount(fetchFn: FetchFn, token: string): Promise<MpAccount> {
  return call<MpAccount>(fetchFn, token, 'GET', '/users/me');
}

/** Credenciais de teste do Mercado Pago começam com TEST-. */
export function isTestToken(token: string): boolean {
  return token.startsWith('TEST-');
}

/** Cria a preferência (página de pagamento do Mercado Pago) só com PIX ou só com cartão. */
export async function createPreference(fetchFn: FetchFn, token: string, input: MpPreferenceInput): Promise<string> {
  // PIX no Mercado Pago é o tipo "bank_transfer". Excluímos o que não é da forma escolhida.
  const excluded = input.method === 'PIX' ? ['credit_card', 'debit_card', 'prepaid_card', 'ticket', 'atm'] : ['bank_transfer', 'ticket', 'atm'];
  const preference = await call<{ id: string; init_point: string; sandbox_init_point?: string }>(fetchFn, token, 'POST', '/checkout/preferences', {
    items: [{ id: input.externalReference, title: input.title, quantity: 1, unit_price: input.amountCents / 100, currency_id: 'BRL' }],
    external_reference: input.externalReference,
    notification_url: input.notificationUrl,
    payment_methods: { excluded_payment_types: excluded.map((id) => ({ id })), installments: input.method === 'CARD' ? 12 : 1 },
    back_urls: { success: input.backUrl, pending: input.backUrl, failure: input.backUrl },
    auto_return: 'approved',
    expires: true,
    expiration_date_to: input.expiresAt.toISOString(),
    statement_descriptor: input.statementDescriptor ?? 'CONSULTA',
  });
  return isTestToken(token) && preference.sandbox_init_point ? preference.sandbox_init_point : preference.init_point;
}

export function getPayment(fetchFn: FetchFn, token: string, paymentId: string): Promise<MpPayment> {
  return call<MpPayment>(fetchFn, token, 'GET', `/v1/payments/${encodeURIComponent(paymentId)}`);
}

/**
 * Assinatura do aviso (webhook): cabeçalho x-signature "ts=...,v1=..." com HMAC-SHA256 de
 * "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" usando a chave secreta do painel do Mercado Pago.
 */
export function isValidSignature(secret: string, signatureHeader: string, requestId: string, dataId: string): boolean {
  const parts = Object.fromEntries(
    signatureHeader.split(',').map((p) => {
      const [k, ...v] = p.trim().split('=');
      return [k, v.join('=')];
    }),
  );
  if (!parts.ts || !parts.v1) return false;
  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  const manifest = `id:${id};request-id:${requestId};ts:${parts.ts};`;
  const expected = createHmac('sha256', secret).update(manifest).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------- OAuth (botão "Conectar com Mercado Pago") ----------

export interface MpOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface MpOAuthTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
  userId: number | null;
}

/** Página de autorização do Mercado Pago, onde o dono da conta faz login e autoriza o sistema. */
export function buildAuthUrl(oauth: MpOAuthConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: oauth.clientId,
    response_type: 'code',
    platform_id: 'mp',
    state,
    redirect_uri: oauth.redirectUri,
  });
  return `https://auth.mercadopago.com/authorization?${params.toString()}`;
}

async function oauthToken(fetchFn: FetchFn, body: Record<string, string>): Promise<MpOAuthTokens> {
  let res: Response;
  try {
    res = await fetchFn(`${API}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new MercadoPagoError('Não foi possível falar com o Mercado Pago. Tente de novo em instantes.', 503);
  }
  if (!res.ok) throw new MercadoPagoError(`O Mercado Pago recusou a autorização (${res.status}).`, res.status);
  const data = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; user_id?: number };
  if (!data.access_token) throw new MercadoPagoError('O Mercado Pago não devolveu a credencial.', 502);
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    // Padrão do Mercado Pago: 180 dias.
    expiresAt: new Date(Date.now() + (data.expires_in ?? 15_552_000) * 1000),
    userId: data.user_id ?? null,
  };
}

/** Troca o código do retorno da autorização pela credencial da conta. */
export function exchangeCode(fetchFn: FetchFn, oauth: MpOAuthConfig, code: string): Promise<MpOAuthTokens> {
  return oauthToken(fetchFn, {
    client_id: oauth.clientId,
    client_secret: oauth.clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: oauth.redirectUri,
  });
}

/** Renova a credencial antes de vencer. O Mercado Pago devolve também um refresh_token novo. */
export function refreshTokens(fetchFn: FetchFn, oauth: MpOAuthConfig, refreshToken: string): Promise<MpOAuthTokens> {
  return oauthToken(fetchFn, {
    client_id: oauth.clientId,
    client_secret: oauth.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
}

/** Valor cobrado para a clínica receber `baseCents` depois da taxa (repasse). */
export function grossUp(baseCents: number, feeBps: number): number {
  if (feeBps <= 0) return baseCents;
  return Math.ceil((baseCents * 10_000) / (10_000 - feeBps));
}
