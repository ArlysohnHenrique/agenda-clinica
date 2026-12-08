import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { ACCESS_COOKIE, REFRESH_COOKIE, REFRESH_COOKIE_PATH, SESSION_HINT_COOKIE } from '../common/cookies';
import { Env } from '../config/env';
import type { IssuedTokens } from './auth.service';

/**
 * Grava e apaga os cookies de sessão.
 * httpOnly: JavaScript não lê. secure: só HTTPS em produção. sameSite strict: bloqueia CSRF.
 */
@Injectable()
export class AuthCookies {
  constructor(private readonly config: ConfigService<Env, true>) {}

  set(res: Response, tokens: IssuedTokens): void {
    res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...this.base(), path: '/', maxAge: tokens.accessMaxAgeMs });
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, { ...this.base(), path: REFRESH_COOKIE_PATH, maxAge: tokens.refreshMaxAgeMs });
    res.cookie(SESSION_HINT_COOKIE, '1', { ...this.base(), sameSite: 'lax', path: '/', maxAge: tokens.refreshMaxAgeMs });
  }

  clear(res: Response): void {
    res.clearCookie(ACCESS_COOKIE, { ...this.base(), path: '/' });
    res.clearCookie(REFRESH_COOKIE, { ...this.base(), path: REFRESH_COOKIE_PATH });
    res.clearCookie(SESSION_HINT_COOKIE, { ...this.base(), sameSite: 'lax', path: '/' });
  }

  private base(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      sameSite: 'strict',
    };
  }
}
