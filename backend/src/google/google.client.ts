/**
 * Chamadas HTTP ao Google (OAuth 2.0 e Google Agenda), sem bibliotecas extras.
 * O `fetch` é injetável para os testes simularem as respostas do Google.
 */

export type FetchFn = typeof fetch;

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

/** Permissões pedidas: e-mail da conta (para mostrar qual está conectada) e criar/editar eventos da agenda. */
export const GOOGLE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events'];

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Erro do Google com a situação já classificada para o sistema reagir. */
export class GoogleApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** A autorização foi revogada ou expirou: o profissional precisa conectar de novo. */
    readonly needsReconnect: boolean,
  ) {
    super(message);
    this.name = 'GoogleApiError';
  }
}

export function buildAuthUrl(config: GoogleOAuthConfig, state: string, loginHint?: string, scopes: string[] = GOOGLE_SCOPES): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    // offline + consent: garante o refresh token, usado para criar salas sem o profissional logado no Google.
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  if (loginHint) params.set('login_hint', loginHint);
  return `${AUTH_URL}?${params.toString()}`;
}

export interface ExchangedTokens {
  refreshToken: string;
  accessToken: string;
  email: string | null;
  grantedScopes: string[];
}

/** Troca o código recebido no retorno do login Google pelos tokens. */
export async function exchangeCode(config: GoogleOAuthConfig, code: string, fetchFn: FetchFn = fetch): Promise<ExchangedTokens> {
  const data = await postForm(
    TOKEN_URL,
    {
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
    },
    fetchFn,
  );
  if (typeof data.refresh_token !== 'string' || typeof data.access_token !== 'string') {
    throw new GoogleApiError('O Google não devolveu a autorização completa. Tente conectar de novo.', 400, true);
  }
  return {
    refreshToken: data.refresh_token,
    accessToken: data.access_token,
    email: emailFromIdToken(data.id_token),
    grantedScopes: typeof data.scope === 'string' ? data.scope.split(' ') : [],
  };
}

/** Gera um token de acesso novo a partir do refresh token guardado. */
export async function refreshAccessToken(config: GoogleOAuthConfig, refreshToken: string, fetchFn: FetchFn = fetch): Promise<string> {
  const data = await postForm(
    TOKEN_URL,
    { refresh_token: refreshToken, client_id: config.clientId, client_secret: config.clientSecret, grant_type: 'refresh_token' },
    fetchFn,
  );
  if (typeof data.access_token !== 'string') throw new GoogleApiError('Resposta inesperada do Google', 502, false);
  return data.access_token;
}

/** Revoga a autorização no Google (ao desconectar). Falhas são ignoradas: o token é apagado do banco de qualquer jeito. */
export async function revokeToken(token: string, fetchFn: FetchFn = fetch): Promise<void> {
  try {
    await fetchFn(REVOKE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
  } catch {
    /* sem rede: o Google expira tokens não usados de qualquer forma */
  }
}

export interface MeetEventInput {
  /** Identificador único da criação (idempotência no Google): usamos o id do atendimento. */
  requestId: string;
  summary: string;
  description: string;
  start: Date;
  end: Date;
  timeZone: string;
}

export interface CreatedMeetEvent {
  eventId: string;
  meetingUrl: string;
}

/** Monta o corpo do evento com uma sala do Meet nova. Sem convidados: o paciente pede para entrar e o profissional admite. */
export function buildMeetEventBody(input: MeetEventInput): Record<string, unknown> {
  return {
    summary: input.summary,
    description: input.description,
    start: { dateTime: input.start.toISOString(), timeZone: input.timeZone },
    end: { dateTime: input.end.toISOString(), timeZone: input.timeZone },
    // Lembrete padrão do Google desligado: o sistema e o próprio profissional cuidam disso.
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] },
    conferenceData: {
      createRequest: { requestId: input.requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } },
    },
  };
}

export async function createMeetEvent(accessToken: string, input: MeetEventInput, fetchFn: FetchFn = fetch): Promise<CreatedMeetEvent> {
  const res = await fetchFn(`${EVENTS_URL}?conferenceDataVersion=1&sendUpdates=none`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(buildMeetEventBody(input)),
  });
  const data = await readJson(res);
  const meetingUrl = meetLinkFrom(data);
  if (typeof data.id !== 'string' || !meetingUrl) {
    throw new GoogleApiError('O Google criou o evento, mas não devolveu o link do Meet. Tente de novo.', 502, false);
  }
  return { eventId: data.id, meetingUrl };
}

/** Atualiza o horário do evento quando o atendimento é remarcado. */
export async function updateEventTimes(
  accessToken: string,
  eventId: string,
  times: { start: Date; end: Date; timeZone: string },
  fetchFn: FetchFn = fetch,
): Promise<void> {
  const res = await fetchFn(`${EVENTS_URL}/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start: { dateTime: times.start.toISOString(), timeZone: times.timeZone },
      end: { dateTime: times.end.toISOString(), timeZone: times.timeZone },
    }),
  });
  await readJson(res);
}

/** Apaga o evento (atendimento cancelado ou deixou de ser por videochamada). Evento já apagado conta como sucesso. */
export async function deleteEvent(accessToken: string, eventId: string, fetchFn: FetchFn = fetch): Promise<void> {
  const res = await fetchFn(`${EVENTS_URL}/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404 || res.status === 410) return;
  if (!res.ok) await readJson(res);
}

// ---------- auxiliares ----------

/** Link do Meet na resposta do evento (hangoutLink ou o ponto de entrada de vídeo). */
export function meetLinkFrom(data: Record<string, unknown>): string | null {
  if (typeof data.hangoutLink === 'string' && data.hangoutLink.startsWith('https://')) return data.hangoutLink;
  const conference = data.conferenceData as { entryPoints?: { entryPointType?: string; uri?: string }[] } | undefined;
  const video = conference?.entryPoints?.find((e) => e.entryPointType === 'video' && e.uri?.startsWith('https://'));
  return video?.uri ?? null;
}

/**
 * E-mail da conta conectada, lido do id_token. O token veio direto do Google, pela conexão
 * HTTPS que nós mesmos abrimos, então não é preciso validar a assinatura (uso só informativo).
 */
export function emailFromIdToken(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as { email?: unknown };
    return typeof payload.email === 'string' ? payload.email.slice(0, 254) : null;
  } catch {
    return null;
  }
}

async function postForm(url: string, body: Record<string, string>, fetchFn: FetchFn): Promise<Record<string, unknown>> {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  return readJson(res);
}

export async function readJson(res: Response): Promise<Record<string, unknown>> {
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* resposta sem JSON */
  }
  if (res.ok) return data;

  // invalid_grant: refresh token revogado ou expirado (no modo de teste do Google, expira em 7 dias).
  const error = typeof data.error === 'string' ? data.error : (data.error as { status?: string } | undefined)?.status;
  const needsReconnect = error === 'invalid_grant' || res.status === 401;
  const message = needsReconnect
    ? 'A conexão com o Google expirou ou foi removida. Conecte a conta Google de novo em Configurações > Google.'
    : res.status === 403
      ? 'O Google recusou a operação (permissão ou limite de uso). Tente de novo em instantes.'
      : 'Não foi possível falar com o Google agora. Tente de novo em instantes.';
  throw new GoogleApiError(message, res.status, needsReconnect);
}
