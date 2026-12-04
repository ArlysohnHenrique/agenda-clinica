import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ClinicsQuery, SetTestDto, TotpCodeDto, UpdatePlanDto, UpdatePricingDto, UpdateSettingsDto, UpdateWaTemplateDto } from './platform.dto';
import { AllowLocked, PlatformGuard, type PlatformRequest } from './platform.guard';
import { Actor, PlatformService } from './platform.service';

/** Painel da plataforma (/plataforma no site). Acesso: ver PlatformGuard. */
@Controller('platform')
@UseGuards(PlatformGuard)
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('status')
  @AllowLocked()
  status(@Req() req: PlatformRequest) {
    return this.platform.status(actor(req));
  }

  @Post('totp/setup')
  @AllowLocked()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  setupTotp(@Req() req: PlatformRequest) {
    return this.platform.setupTotp(actor(req));
  }

  @Post('totp/enable')
  @AllowLocked()
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  enableTotp(@Req() req: PlatformRequest, @Body() dto: TotpCodeDto) {
    return this.platform.enableTotp(actor(req), dto.code);
  }

  @Post('unlock')
  @AllowLocked()
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  unlock(@Req() req: PlatformRequest, @Body() dto: TotpCodeDto) {
    return this.platform.unlock(actor(req), dto.code);
  }

  @Post('lock')
  @AllowLocked()
  @HttpCode(204)
  async lock(@Req() req: PlatformRequest) {
    await this.platform.lock(actor(req));
  }

  @Get('overview')
  overview() {
    return this.platform.overview();
  }

  @Get('clinics')
  clinics(@Query() query: ClinicsQuery) {
    return this.platform.clinics(query);
  }

  @Get('clinics/:id')
  clinic(@Req() req: PlatformRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.platform.clinic(actor(req), id);
  }

  @Put('clinics/:id/plan')
  updatePlan(@Req() req: PlatformRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePlanDto) {
    return this.platform.updatePlan(actor(req), id, dto);
  }

  @Put('clinics/:id/test')
  setTest(@Req() req: PlatformRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetTestDto) {
    return this.platform.setTest(actor(req), id, dto.isTest);
  }

  @Get('pricing')
  pricing() {
    return this.platform.getPricing();
  }

  @Put('pricing')
  updatePricing(@Req() req: PlatformRequest, @Body() dto: UpdatePricingDto) {
    return this.platform.updatePricing(actor(req), dto);
  }

  @Get('settings')
  settings() {
    return this.platform.listSettings();
  }

  @Put('settings')
  updateSettings(@Req() req: PlatformRequest, @Body() dto: UpdateSettingsDto) {
    return this.platform.updateSettings(actor(req), dto.values);
  }

  @Get('whatsapp')
  whatsapp() {
    return this.platform.whatsapp();
  }

  @Post('whatsapp/connect')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  connectWhatsapp(@Req() req: PlatformRequest) {
    return this.platform.connectWhatsapp(actor(req));
  }

  @Post('whatsapp/disconnect')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  disconnectWhatsapp(@Req() req: PlatformRequest) {
    return this.platform.disconnectWhatsapp(actor(req));
  }

  @Get('whatsapp/templates')
  whatsappTemplates() {
    return this.platform.whatsappTemplates();
  }

  @Put('whatsapp/templates/:key')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  updateWhatsappTemplate(@Req() req: PlatformRequest, @Param('key') key: string, @Body() dto: UpdateWaTemplateDto) {
    return this.platform.updateWhatsappTemplate(actor(req), key, dto.variants);
  }

  /** Volta ao texto padrão do sistema. */
  @Delete('whatsapp/templates/:key')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  resetWhatsappTemplate(@Req() req: PlatformRequest, @Param('key') key: string) {
    return this.platform.resetWhatsappTemplate(actor(req), key);
  }

  @Get('governance')
  governance() {
    return this.platform.governance();
  }

  @Get('audit')
  audit() {
    return this.platform.auditLog();
  }

  @Delete('admins/:userId/totp')
  @HttpCode(204)
  async resetTotp(@Req() req: PlatformRequest, @Param('userId', ParseUUIDPipe) userId: string) {
    await this.platform.resetTotp(actor(req), userId);
  }
}

function actor(req: PlatformRequest): Actor {
  return { user: req.user, email: req.platformEmail ?? '', ip: req.ip };
}
