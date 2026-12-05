import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Public, Roles, SkipCsrf } from '../common/decorators';
import { CheckoutDto } from './billing.dto';
import { BillingService } from './billing.service';

/** Assinatura do sistema (tela "Assinatura" do administrador da clínica). */
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  @Roles(Role.ADMIN)
  status(@CurrentUser() user: AuthUser) {
    return this.billing.status(user);
  }

  @Post('checkout')
  @Roles(Role.ADMIN)
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  checkout(@CurrentUser() user: AuthUser, @Body() dto: CheckoutDto) {
    return this.billing.checkout(user, dto.plan, dto.cycle, dto.method);
  }
}

/** Aviso do Mercado Pago da plataforma (pagamento de assinatura). Conferido na API antes de ativar. */
@Controller('public/billing')
export class PublicBillingController {
  constructor(private readonly billing: BillingService) {}

  /** Planos e preços mostrados na página de apresentação. */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('pricing')
  pricing() {
    return this.billing.publicPricing();
  }

  @Public()
  @SkipCsrf()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('mercadopago')
  @HttpCode(200)
  async webhook(@Query() query: Record<string, unknown>, @Body() body: Record<string, unknown>): Promise<{ ok: true }> {
    const data = (body?.data ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
    const type = str(query.type) ?? str(body?.type) ?? str(query.topic) ?? str(body?.topic);
    const dataId = str(query['data.id']) ?? str(data.id) ?? (type === 'payment' ? str(query.id) : undefined);
    await this.billing.handleWebhook(type, dataId);
    return { ok: true };
  }
}
