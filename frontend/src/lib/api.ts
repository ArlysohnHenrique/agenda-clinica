/**
 * Cliente HTTP da aplicação.
 * - Os tokens ficam em cookies httpOnly: o JavaScript nunca os vê (proteção contra XSS).
 * - Envia X-Requested-With em todas as chamadas (exigido pelo backend contra CSRF).
 * - Se o token de acesso expirar (401), renova uma única vez e repete a chamada.
 */

import { reportPlanLimit } from './planLimit';

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Campos extras da resposta de erro (ex.: archivedPatientId). */
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Query = Record<string, string | number | boolean | undefined | null>;

interface RequestOptions {
  body?: unknown;
  query?: Query;
}

/** Rotas em que um 401 significa credencial errada, e não token expirado. */
const NO_REFRESH_PATHS = new Set(['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']);

let refreshing: Promise<boolean> | null = null;
let onSessionExpired: (() => void) | null = null;

/** Chamado quando a sessão não pode mais ser renovada (o app volta para o login). */
export function setSessionExpiredHandler(handler: () => void): void {
  onSessionExpired = handler;
}

function buildUrl(path: string, query?: Query): string {
  const params = new URLSearchParams();
  Object.entries(query ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  });
  const qs = params.toString();
  return `${BASE_URL}${path}${qs ? `?${qs}` : ''}`;
}

function send(method: Method, path: string, options: RequestOptions): Promise<Response> {
  return fetch(buildUrl(path, options.query), {
    method,
    credentials: 'include',
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function refreshSession(): Promise<boolean> {
  // Várias chamadas simultâneas compartilham a mesma renovação.
  refreshing ??= send('POST', '/auth/refresh', {})
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function parseError(res: Response): Promise<ApiError> {
  let message = 'Algo deu errado. Tente novamente.';
  let details: Record<string, unknown> = {};
  try {
    const data = (await res.json()) as { message?: string | string[] } & Record<string, unknown>;
    details = data;
    if (Array.isArray(data.message)) message = data.message.join('\n');
    else if (data.message) message = data.message;
  } catch {
    /* resposta sem JSON */
  }
  if (res.status === 429) message = 'Muitas tentativas. Aguarde um pouco e tente novamente.';
  return new ApiError(res.status, message, details);
}

/** Faz a chamada (renovando a sessão se preciso) e lança ApiError se a resposta não for de sucesso. */
async function fetchOk(method: Method, path: string, options: RequestOptions = {}): Promise<Response> {
  let res = await send(method, path, options);

  if (res.status === 401 && !NO_REFRESH_PATHS.has(path)) {
    await refreshSession();
    // Repete mesmo se a renovação falhou: outra aba pode já ter renovado os cookies.
    res = await send(method, path, options);
    if (res.status === 401) onSessionExpired?.();
  }

  if (!res.ok) {
    const error = await parseError(res);
    reportPlanLimit(error);
    throw error;
  }
  return res;
}

async function request<T>(method: Method, path: string, options: RequestOptions = {}): Promise<T> {
  const res = await fetchOk(method, path, options);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Baixa um arquivo gerado pela API (POST) e devolve o conteúdo com o nome sugerido pelo servidor. */
async function download(path: string, body?: unknown): Promise<{ blob: Blob; filename: string | null }> {
  const res = await fetchOk('POST', path, { body });
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? null;
  return { blob: await res.blob(), filename };
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  delete: <T>(path: string) => request<T>('DELETE', path),
  download,
};
