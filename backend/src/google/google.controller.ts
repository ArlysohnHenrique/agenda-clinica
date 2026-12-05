import { Controller, Delete, Get, HttpCode, HttpStatus, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Public } from '../common/decorators';
import { OAuthStateCookie } from '../common/oauth-state-cookie';
import { Env } from '../config/env';
import { GoogleService, GoogleStatus } from './google.service';

@Controller('google')
export class GoogleController {
  private readonly stateCookie: OAuthStateCookie;

  constructor(
    private readonly google: GoogleService,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.stateCookie = new OAuthStateCookie('oauth_google', () => google.oauthConfig?.redirectUri, config.get('NODE_ENV', { infer: true }) === 'production');
  }

  @Get('status')
  status(@CurrentUser() user: AuthUser): Promise<GoogleStatus> {
    return this.google.status(user);
  }

  /** Devolve o endereço do login Google; o frontend leva o usuário até lá. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('connect')
  async connect(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response): Promise<{ url: string }> {
    const { url, state } = await this.google.startConnect(user);
    this.stateCookie.set(res, state);
    return { url };
  }

  /** Retorno do login Google: conclui a conexão e volta para Configurações > Google com o resultado. */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.google.handleCallback({ code, state, error, cookieState: this.stateCookie.read(req) });
    this.stateCookie.clear(res);
    res.redirect(303, `${this.config.get('FRONTEND_URL', { infer: true })}/configuracoes?aba=google&google=${result}`);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete()
  disconnect(@CurrentUser() user: AuthUser): Promise<void> {
    return this.google.disconnect(user);
  }
}
