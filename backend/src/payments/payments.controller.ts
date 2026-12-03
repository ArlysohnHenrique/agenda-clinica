import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Public, Roles, SkipCsrf } from '../common/decorators';
import { CheckoutDto, UpdatePaymentSettingsDto } from './payments.dto';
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
  link(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<PaymentLinkView> {
    return this.payments.createLink(user, id);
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
