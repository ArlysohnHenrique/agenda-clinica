import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Public } from '../common/decorators';
import type { SendNowResult } from '../whatsapp/wa-outbox.service';
import { PortalRescheduleDto, PortalSlotsQuery } from './portal.dto';
import { PortalService, PortalView } from './portal.service';

/** Equipe: link pessoal do paciente (copiar, enviar pelo WhatsApp, gerar outro). */
@Controller('patients/:id/portal-link')
export class PortalLinkController {
  constructor(private readonly portal: PortalService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<{ url: string }> {
    return this.portal.getLink(user, id);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('send')
  send(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<SendNowResult & { url: string }> {
    return this.portal.sendLink(user, id);
  }

  /** Gera outro link: o anterior para de funcionar. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reset')
  reset(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<{ url: string }> {
    return this.portal.resetLink(user, id);
  }
}

/** Página do paciente: /paciente/<token>. */
@Public()
@Controller('public/portal/:token')
export class PublicPortalController {
  constructor(private readonly portal: PortalService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get()
  view(@Param('token') token: string): Promise<PortalView> {
    return this.portal.view(token);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('appointments/:id/slots')
  slots(@Param('token') token: string, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Query() query: PortalSlotsQuery): Promise<string[]> {
    return this.portal.slots(token, id, query.date);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(204)
  @Post('appointments/:id/reschedule')
  reschedule(@Param('token') token: string, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() dto: PortalRescheduleDto): Promise<void> {
    return this.portal.reschedule(token, id, dto.startsAt);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(204)
  @Post('appointments/:id/cancel')
  cancel(@Param('token') token: string, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<void> {
    return this.portal.cancel(token, id);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('appointments/:id/pay')
  pay(@Param('token') token: string, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<{ url: string }> {
    return this.portal.pay(token, id);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(204)
  @Post('offers/:offerId/claim')
  claim(@Param('token') token: string, @Param('offerId', new ParseUUIDPipe({ version: '4' })) offerId: string): Promise<void> {
    return this.portal.claim(token, offerId);
  }
}
