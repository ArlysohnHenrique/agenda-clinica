import { Body, Controller, Delete, Get, HttpCode, Logger, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { unlink } from 'node:fs/promises';
import { Throttle } from '@nestjs/throttler';
import { BackupDownloadDto, ClinicsQuery, DrivePasswordDto, SetTestDto, TotpCodeDto, UpdatePlanDto, UpdatePricingDto, UpdateSettingsDto, UpdateWaTemplateDto, WaMessagesQuery } from './platform.dto';
import { AllowLocked, PlatformGuard, type PlatformRequest } from './platform.guard';
import { Actor, PlatformService } from './platform.service';
import { ConfigService } from '@nestjs/config';
import { OAuthStateCookie } from '../common/oauth-state-cookie';
import { Env } from '../config/env';
import { CloudBackupService } from './cloud-backup.service';

/** Painel da plataforma (/plataforma no site). Acesso: ver PlatformGuard. */
@Controller('platform')
@UseGuards(PlatformGuard)
export class PlatformController {
  /** Mesmo cookie do retorno do Google (o Drive usa o endereço de retorno do Meet). */
  private readonly googleStateCookie: OAuthStateCookie;

  constructor(
    private readonly platform: PlatformService,
    private readonly cloudBackup: CloudBackupService,
    config: ConfigService<Env, true>,
  ) {
    this.googleStateCookie = new OAuthStateCookie('oauth_google', () => cloudBackup.oauthConfig?.redirectUri, config.get('NODE_ENV', { infer: true }) === 'production');
  }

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

  /** Fila de mensagens (sem dados do paciente). */
  @Get('whatsapp/messages')
  whatsappMessages(@Query() query: WaMessagesQuery) {
    return this.platform.whatsappMessages(query);
  }

  /** Apaga da fila as mensagens já resolvidas com mais de 7 dias. */
  @Post('whatsapp/messages/cleanup')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  cleanupWhatsappMessages(@Req() req: PlatformRequest) {
    return this.platform.cleanupWhatsappMessages(actor(req));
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

  @Get('backups')
  backups() {
    return this.platform.backupsOverview();
  }

  /** Backup completo do banco, cifrado com a senha digitada. Exige um código novo do autenticador. */
  @Post('backups/download')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  async downloadBackup(@Req() req: PlatformRequest, @Body() dto: BackupDownloadDto, @Res() res: Response) {
    const file = await this.platform.createBackup(actor(req), dto.code, dto.password);
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    res.setHeader('Cache-Control', 'no-store');
    res.download(file.path, `senspsi-backup-${stamp}.spbk`, (error) => {
      if (error) new Logger(PlatformController.name).warn(`Envio do backup interrompido: ${error.message}`);
      void unlink(file.path).catch(() => undefined);
    });
  }

  /** Mostra a chave do prontuário. Exige um código novo do autenticador; avisa os administradores por e-mail. */
  @Post('encryption-key/reveal')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  revealKey(@Req() req: PlatformRequest, @Body() dto: TotpCodeDto, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.platform.revealRecordsKey(actor(req), dto.code);
  }

  @Get('backups/railway')
  railwayBackups() {
    return this.platform.railwayBackups();
  }

  @Post('backups/railway')
  @HttpCode(204)
  @Throttle({ default: { limit: 3, ttl: 10 * 60_000 } })
  async createRailwayBackup(@Req() req: PlatformRequest) {
    await this.platform.createRailwayBackup(actor(req));
  }

  // ---------------------------------------------------------- backup diário no Google Drive

  @Get('drive')
  driveStatus() {
    return this.cloudBackup.status();
  }

  @Get('drive/files')
  driveFiles() {
    return this.cloudBackup.files();
  }

  /** Conectar (ou trocar) a conta: exige um código novo do autenticador e define a senha dos backups automáticos. */
  @Post('drive/connect')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  async connectDrive(@Req() req: PlatformRequest, @Body() dto: DrivePasswordDto, @Res({ passthrough: true }) res: Response) {
    const a = actor(req);
    await this.platform.confirmCode(a, dto.code, 'DRIVE_CONNECT_FAILED');
    const { url, state } = await this.cloudBackup.startConnect(a.email, dto.password);
    this.googleStateCookie.set(res, state);
    return { url };
  }

  @Put('drive/password')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  async changeDrivePassword(@Req() req: PlatformRequest, @Body() dto: DrivePasswordDto) {
    const a = actor(req);
    await this.platform.confirmCode(a, dto.code, 'DRIVE_PASSWORD_FAILED');
    await this.cloudBackup.changePassword(a.email, dto.password);
  }

  @Post('drive/run')
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 10 * 60_000 } })
  runDriveBackup(@Req() req: PlatformRequest) {
    return this.cloudBackup.run('manual', actor(req).email);
  }

  @Delete('drive')
  @HttpCode(204)
  async disconnectDrive(@Req() req: PlatformRequest) {
    await this.cloudBackup.disconnect(actor(req).email);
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
