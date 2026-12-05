import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Request, Response } from 'express';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Public, Roles, SkipCsrf } from '../common/decorators';
import { OAuthStateCookie } from '../common/oauth-state-cookie';
import { Env } from '../config/env';
import { CheckoutDto, PaymentLinkDto, UpdatePaymentSettingsDto } from './payments.dto';
import { PaymentLinkView, PaymentSettingsView, PaymentsService, PublicPaymentView } from './payments.service';

@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Roles(Role.ADMIN)
  @Get('clinic/payments')
  settings(@CurrentUser() user: AuthUser): Promise<PaymentSettingsView> {
    return this.payments.getSettings(user);
  }

  @Roles(Role.ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch('clinic/payments')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdatePaymentSettingsDto): Promise<PaymentSettingsView> {
    return this.payments.updateSettings(user, dto);
  }

  @Roles(Role.ADMIN)
  @Delete('clinic/payments')
  disconnect(@CurrentUser() user: AuthUser): Promise<PaymentSettingsView> {
    return this.payments.disconnect(user);
  }

  /** Gera (ou renova) o link de pagamento do atendimento para enviar ao paciente. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('appointments/:id/payment-link')
  link(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: PaymentLinkDto,
  ): Promise<PaymentLinkView> {
    return this.payments.createLink(user, id, dto.sendWhatsApp === true);
  }
}

/** Botão "Conectar com Mercado Pago" (OAuth), no mesmo modelo da conexão com o Google. */
@Controller('mercadopago')
export class MercadoPagoOAuthController {
  private readonly stateCookie: OAuthStateCookie;

  constructor(
    private readonly payments: PaymentsService,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.stateCookie = new OAuthStateCookie('oauth_mercadopago', () => payments.oauthConfig?.redirectUri, config.get('NODE_ENV', { infer: true }) === 'production');
  }

  /** Devolve o endereço de autorização do Mercado Pago; o frontend leva o administrador até lá. */
  @Roles(Role.ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('connect')
  async connect(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response): Promise<{ url: string }> {
    const { url, state } = await this.payments.startConnect(user);
    this.stateCookie.set(res, state);
    return { url };
  }

  /** Retorno da autorização: conclui a conexão e volta para Clínica com o resultado. */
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
    const result = await this.payments.handleCallback({ code, state, error, cookieState: this.stateCookie.read(req) });
    this.stateCookie.clear(res);
    res.redirect(303, `${this.config.get('FRONTEND_URL', { infer: true })}/configuracoes?aba=pagamentos&mercadopago=${result}`);
  }
}

/** Rotas abertas: página do paciente e aviso do Mercado Pago. */
@Public()
@Controller('public/payments')
export class PublicPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get(':token')
  get(@Param('token') token: string): Promise<PublicPaymentView> {
    return this.payments.getPublic(token);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':token/checkout')
  @HttpCode(200)
  checkout(@Param('token') token: string, @Body() dto: CheckoutDto): Promise<{ url: string }> {
    return this.payments.checkout(token, dto.method);
  }

  /**
   * Aviso do Mercado Pago. Formatos aceitos: Webhooks (?type=payment&data.id=123, ou o mesmo no corpo)
   * e IPN antigo (?topic=payment&id=123). O pagamento é sempre conferido na API antes de dar baixa.
   */
  @SkipCsrf()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('mercadopago/:clinicId')
  @HttpCode(200)
  async webhook(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Query() query: Record<string, unknown>,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
  ): Promise<{ ok: true }> {
    const data = (body?.data ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
    const type = str(query.type) ?? str(body?.type) ?? str(query.topic) ?? str(body?.topic);
    const dataId = str(query['data.id']) ?? str(data.id) ?? (type === 'payment' ? str(query.id) : undefined);
    await this.payments.handleWebhook({
      clinicId,
      type,
      dataId,
      signature: req.get('x-signature') ?? undefined,
      requestId: req.get('x-request-id') ?? undefined,
    });
    return { ok: true };
  }
}
