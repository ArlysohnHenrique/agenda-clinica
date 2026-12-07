import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthUser } from '../common/auth-user';
import { REFRESH_COOKIE } from '../common/cookies';
import { CurrentUser, Public } from '../common/decorators';
import { AuthCookies } from './auth-cookies';
import { ForgotPasswordDto, LoginDto, RegisterDto, ResendVerificationDto, ResetPasswordDto, VerifyEmailDto } from './auth.dto';
import { AuthService, PublicUser, RefreshRaceException, RequestMeta } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: AuthCookies,
  ) {}

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60 * 60_000 } })
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicUser | { pending: true }> {
    const result = await this.auth.register(dto, this.meta(req));
    // Com confirmação de e-mail: a resposta é a mesma exista o e-mail ou não (ver AuthService.register).
    if (result.kind === 'pending') {
      res.status(HttpStatus.ACCEPTED);
      return { pending: true };
    }
    this.cookies.set(res, result.tokens);
    return this.auth.me(result.tokens.userId);
  }

  /** Link do e-mail de confirmação (a página /confirmar-email chama esta rota). */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('verify-email')
  async verifyEmail(@Body() dto: VerifyEmailDto, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<PublicUser> {
    const tokens = await this.auth.verifyEmail(dto.token, this.meta(req));
    this.cookies.set(res, tokens);
    return this.auth.me(tokens.userId);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60 * 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('resend-verification')
  async resendVerification(@Body() dto: ResendVerificationDto): Promise<void> {
    await this.auth.resendVerification(dto.email);
  }

  /** "Esqueci minha senha": manda o link por e-mail (responde igual exista o e-mail ou não). */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto): Promise<void> {
    await this.auth.forgotPassword(dto.email);
  }

  /** Página /nova-senha: troca a senha com o token do link. Não entra sozinho: a pessoa faz login com a senha nova. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request): Promise<void> {
    await this.auth.resetPassword(dto, this.meta(req));
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<PublicUser> {
    const tokens = await this.auth.login(dto, this.meta(req));
    this.cookies.set(res, tokens);
    return this.auth.me(tokens.userId);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    try {
      const tokens = await this.auth.refresh(this.readRefreshCookie(req), this.meta(req));
      this.cookies.set(res, tokens);
    } catch (error) {
      if (!(error instanceof RefreshRaceException)) this.cookies.clear(res);
      throw error;
    }
  }

  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(this.readRefreshCookie(req));
    this.cookies.clear(res);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<PublicUser> {
    return this.auth.me(user.id);
  }

  // ---------- auxiliares ----------

  private meta(req: Request): RequestMeta {
    return { ip: req.ip, userAgent: req.get('user-agent') };
  }

  private readRefreshCookie(req: Request): string | undefined {
    const value: unknown = req.cookies?.[REFRESH_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }
}
