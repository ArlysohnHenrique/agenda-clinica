export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
/** O refresh token só é enviado pelo navegador para as rotas de autenticação. */
export const REFRESH_COOKIE_PATH = '/api/auth';
/**
 * Marcador de "tem sessão" (valor fixo, sem dado nenhum), com a mesma validade do refresh token.
 * Serve só para o servidor decidir o que mostrar em "/": quem não tem sessão vai direto para a apresentação (/conheca).
 * SameSite lax: vem também quando a pessoa chega por um link de outro site (os cookies da sessão, strict, não vêm).
 */
export const SESSION_HINT_COOKIE = 'has_session';
