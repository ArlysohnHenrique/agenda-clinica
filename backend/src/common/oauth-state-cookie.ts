import { timingSafeEqual } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import { sha256Hex } from './crypto';

/** Tempo para concluir a autorização no Google ou no Mercado Pago depois de clicar em "Conectar". */
const MAX_AGE_MS = 10 * 60_000;

/**
 * Prende a conexão (OAuth) ao navegador de quem clicou em "Conectar".
 * Sem isso, alguém poderia gerar o link de autorização na própria clínica e convencer outra pessoa
 * a autorizar a conta dela (Google ou Mercado Pago), que ficaria ligada à clínica de quem enviou o link.
 *
 * O cookie leva o mesmo "state" do endereço de autorização. SameSite=Lax (e não Strict) porque a volta
 * é uma navegação vinda de outro site; o caminho é só o do retorno, então ele não vai em mais nada.
 */
export class OAuthStateCookie {
  constructor(
    private readonly name: string,
    private readonly redirectUri: () => string | undefined,
    private readonly secure: boolean,
  ) {}

  set(res: Response, state: string): void {
    res.cookie(this.name, state, { ...this.options(), maxAge: MAX_AGE_MS });
  }

  clear(res: Response): void {
    res.clearCookie(this.name, this.options());
  }

  read(req: Request): string | undefined {
    const value: unknown = req.cookies?.[this.name];
    return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : undefined;
  }

  private options(): CookieOptions {
    const uri = this.redirectUri();
    return { httpOnly: true, secure: this.secure, sameSite: 'lax', path: uri ? new URL(uri).pathname : '/' };
  }
}

/** O state que voltou na URL é o mesmo guardado no navegador? */
export function sameState(fromUrl: string, fromCookie: string | undefined): boolean {
  if (!fromCookie) return false;
  return timingSafeEqual(Buffer.from(sha256Hex(fromUrl)), Buffer.from(sha256Hex(fromCookie)));
}
