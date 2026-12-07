import { BadRequestException, ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { hkdfSync } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { decryptText, encryptText, randomToken, sha256Hex } from '../common/crypto';
import { sameState } from '../common/oauth-state-cookie';
import { Env } from '../config/env';
import { EmailService } from '../email/email.service';
import { backupFailedMessage } from '../email/templates';
import { buildAuthUrl, exchangeCode, FetchFn, GoogleApiError, GoogleOAuthConfig, refreshAccessToken, revokeToken } from '../google/google.client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { BackupService } from './backup.service';
import { DRIVE_SCOPE, ensureFolder, listFiles, trashFile, uploadFile, type DriveFile } from './drive.client';

/** Quantos backups diários ficam no Drive (os mais antigos vão para a lixeira do Drive). */
export const DRIVE_KEEP = 30;
export const DRIVE_FOLDER_NAME = 'SensPsi Backups';
/** O "state" da conexão do Drive começa assim: o retorno do Google (mesmo endereço do Meet) sabe para onde mandar. */
export const DRIVE_STATE_PREFIX = 'drive_';
const STATE_TTL_MS = 10 * 60_000;
/** Um backup "travado" há mais que isso (servidor reiniciado no meio) pode ser refeito. */
const STALE_RUN_MS = 2 * 60 * 60_000;
const ID = 1;

export type DriveConnectResult = 'conectado' | 'cancelado' | 'erro' | 'sem-permissao';

/**
 * Backup diário automático: gera o mesmo arquivo cifrado do botão "Gerar e baixar backup" e envia para uma pasta
 * no Google Drive da conta conectada no painel. A senha dos backups automáticos é definida ao conectar e fica
 * cifrada no banco (chave derivada da chave do prontuário).
 */
@Injectable()
export class CloudBackupService {
  private readonly logger = new Logger(CloudBackupService.name);
  private readonly key: Buffer;
  /** Substituível nos testes. */
  fetchFn: FetchFn = fetch;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<Env, true>,
    private readonly backups: BackupService,
    private readonly email: EmailService,
  ) {
    const recordsKey = Buffer.from(config.get('RECORDS_ENCRYPTION_KEY', { infer: true }), 'base64');
    this.key = Buffer.from(hkdfSync('sha256', recordsKey, Buffer.alloc(0), 'cloud-backup', 32));
  }

  /** Mesmo cliente OAuth e endereço de retorno da conexão do Meet. */
  get oauthConfig(): GoogleOAuthConfig | null {
    const clientId = this.settings.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = this.settings.get('GOOGLE_CLIENT_SECRET', { infer: true });
    if (!clientId || !clientSecret) return null;
    const redirectUri = this.settings.get('GOOGLE_REDIRECT_URI', { infer: true }) ?? `${this.config.get('PUBLIC_API_URL', { infer: true })}/google/callback`;
    return { clientId, clientSecret, redirectUri };
  }

  async status() {
    const row = await this.prisma.cloudBackup.findUnique({ where: { id: ID } });
    const connected = !!row?.refreshTokenEnc;
    return {
      configured: !!this.oauthConfig,
      connected,
      email: connected ? row.googleEmail : null,
      connectedAt: connected ? row.connectedAt : null,
      connectedBy: connected ? row.connectedByEmail : null,
      keep: DRIVE_KEEP,
      folderName: DRIVE_FOLDER_NAME,
      running: !!row?.runningSince && Date.now() - row.runningSince.getTime() < STALE_RUN_MS,
      lastRunAt: row?.lastRunAt ?? null,
      lastSuccessAt: row?.lastSuccessAt ?? null,
      lastError: row?.lastError ?? null,
      lastFileName: row?.lastFileName ?? null,
      lastBytes: row?.lastBytes ?? null,
    };
  }

  // ------------------------------------------------------------ conexão

  /** Começa a conexão: guarda a senha escolhida (só vale se a conexão terminar) e devolve o login do Google. */
  async startConnect(adminEmail: string, password: string): Promise<{ url: string; state: string }> {
    const oauth = this.oauthConfig;
    if (!oauth) throw new ServiceUnavailableException('Configure o Client ID e o Client Secret do Google nas Configurações primeiro');
    const state = DRIVE_STATE_PREFIX + randomToken(32);
    const data = {
      oauthStateHash: sha256Hex(state),
      oauthStateExpiresAt: new Date(Date.now() + STATE_TTL_MS),
      pendingPasswordEnc: encryptText(password, this.key),
      connectedByEmail: adminEmail,
    };
    await this.prisma.cloudBackup.upsert({ where: { id: ID }, create: { id: ID, ...data }, update: data });
    return { url: buildAuthUrl(oauth, state, adminEmail, ['openid', 'email', DRIVE_SCOPE]), state };
  }

  async handleCallback(query: { code?: string; state?: string; error?: string; cookieState?: string }): Promise<DriveConnectResult> {
    const oauth = this.oauthConfig;
    if (!oauth || typeof query.state !== 'string' || query.state.length > 200) return 'erro';
    const stateHash = sha256Hex(query.state);
    const row = await this.prisma.cloudBackup.findFirst({ where: { id: ID, oauthStateHash: stateHash, oauthStateExpiresAt: { gt: new Date() } } });
    // Uso único: o state é apagado antes de qualquer outra coisa.
    const { count } = await this.prisma.cloudBackup.updateMany({
      where: { id: ID, oauthStateHash: stateHash },
      data: { oauthStateHash: null, oauthStateExpiresAt: null },
    });
    if (!row || count === 0 || !row.pendingPasswordEnc) return 'erro';
    if (!sameState(query.state, query.cookieState)) return 'erro';
    if (query.error || typeof query.code !== 'string') return query.error === 'access_denied' ? 'cancelado' : 'erro';

    try {
      const tokens = await exchangeCode(oauth, query.code, this.fetchFn);
      if (!tokens.grantedScopes.includes(DRIVE_SCOPE)) {
        await revokeToken(tokens.refreshToken, this.fetchFn);
        return 'sem-permissao';
      }
      // Conta nova: a pasta antiga (de outra conta) não vale mais.
      const sameAccount = !!row.refreshTokenEnc && row.googleEmail === tokens.email;
      if (row.refreshTokenEnc && !sameAccount) await revokeToken(this.decrypt(row.refreshTokenEnc), this.fetchFn);
      await this.prisma.cloudBackup.update({
        where: { id: ID },
        data: {
          refreshTokenEnc: encryptText(tokens.refreshToken, this.key),
          googleEmail: tokens.email,
          folderId: sameAccount ? row.folderId : null,
          passwordEnc: row.pendingPasswordEnc,
          pendingPasswordEnc: null,
          connectedAt: new Date(),
          lastError: null,
        },
      });
      await this.audit(row.connectedByEmail ?? 'desconhecido', 'DRIVE_CONNECT', tokens.email ?? undefined);
      return 'conectado';
    } catch (error) {
      this.logger.warn(`Falha ao conectar o Google Drive: ${(error as Error).message}`);
      return 'erro';
    }
  }

  async disconnect(adminEmail: string): Promise<void> {
    const row = await this.prisma.cloudBackup.findUnique({ where: { id: ID } });
    if (row?.refreshTokenEnc) await revokeToken(this.decrypt(row.refreshTokenEnc), this.fetchFn);
    await this.prisma.cloudBackup.deleteMany({ where: { id: ID } });
    await this.audit(adminEmail, 'DRIVE_DISCONNECT', row?.googleEmail ?? undefined);
  }

  /** Troca a senha dos próximos backups (os já enviados continuam com a senha antiga). */
  async changePassword(adminEmail: string, password: string): Promise<void> {
    const { count } = await this.prisma.cloudBackup.updateMany({
      where: { id: ID, refreshTokenEnc: { not: null } },
      data: { passwordEnc: encryptText(password, this.key) },
    });
    if (count === 0) throw new BadRequestException('Conecte o Google Drive primeiro');
    await this.audit(adminEmail, 'DRIVE_PASSWORD');
  }

  async files(): Promise<DriveFile[]> {
    const row = await this.connectedRow();
    if (!row.folderId) return [];
    const token = await this.accessToken(row.refreshTokenEnc);
    return this.drive(() => listFiles(token, row.folderId!, this.fetchFn));
  }

  // ------------------------------------------------------------ backup

  /** Todo dia às 4h (horário de Brasília), depois da limpeza da madrugada. */
  @Cron('0 4 * * *', { timeZone: 'America/Sao_Paulo' })
  async daily(): Promise<void> {
    const row = await this.prisma.cloudBackup.findUnique({ where: { id: ID }, select: { refreshTokenEnc: true } });
    if (!row?.refreshTokenEnc) return;
    try {
      await this.run('automático');
    } catch {
      /* já registrado e avisado em run() */
    }
  }

  /**
   * Gera o backup, envia ao Drive e apaga os mais antigos. Só um por vez (trava no banco, que vale
   * também com mais de uma instância da API). Falha: fica registrada no painel e os administradores recebem e-mail.
   */
  async run(trigger: 'automático' | 'manual', adminEmail?: string): Promise<{ fileName: string; bytes: number }> {
    const now = new Date();
    const { count } = await this.prisma.cloudBackup.updateMany({
      where: {
        id: ID,
        refreshTokenEnc: { not: null },
        OR: [{ runningSince: null }, { runningSince: { lt: new Date(now.getTime() - STALE_RUN_MS) } }],
      },
      data: { runningSince: now },
    });
    if (count === 0) {
      const connected = await this.prisma.cloudBackup.count({ where: { id: ID, refreshTokenEnc: { not: null } } });
      throw connected ? new ConflictException('Já tem um backup sendo enviado. Aguarde alguns minutos.') : new BadRequestException('Conecte o Google Drive primeiro');
    }

    let tmpPath: string | null = null;
    try {
      const row = await this.connectedRow();
      if (!row.passwordEnc) throw new Error('Senha dos backups automáticos não definida. Conecte o Google Drive de novo.');
      const token = await this.accessToken(row.refreshTokenEnc);
      const folderId = await this.drive(() => ensureFolder(token, row.folderId, DRIVE_FOLDER_NAME, this.fetchFn));
      if (folderId !== row.folderId) await this.prisma.cloudBackup.update({ where: { id: ID }, data: { folderId } });

      const file = await this.backups.createBackupFile(this.decrypt(row.passwordEnc));
      tmpPath = file.path;
      const stamp = now.toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 16).replace(/[-:]/g, '').replace(' ', '-');
      const fileName = `senspsi-backup-${stamp}.spbk`;
      await this.drive(async () => uploadFile(token, folderId, fileName, await readFile(file.path), this.fetchFn));
      await this.prune(token, folderId);

      await this.prisma.cloudBackup.update({
        where: { id: ID },
        data: { runningSince: null, lastRunAt: now, lastSuccessAt: new Date(), lastError: null, lastFileName: fileName, lastBytes: file.bytes },
      });
      await this.audit(adminEmail ?? 'sistema', 'DRIVE_BACKUP', fileName, `${trigger} · ${(file.bytes / 1024 / 1024).toFixed(2)} MB · ${file.rows} registros`);
      return { fileName, bytes: file.bytes };
    } catch (error) {
      const message = (error as Error).message.slice(0, 480);
      this.logger.error(`Backup no Google Drive falhou (${trigger}): ${message}`);
      await this.prisma.cloudBackup.updateMany({ where: { id: ID }, data: { runningSince: null, lastRunAt: now, lastError: message } });
      await this.audit(adminEmail ?? 'sistema', 'DRIVE_BACKUP_FAILED', undefined, `${trigger} · ${message}`);
      if (trigger === 'automático') await this.alertFailure(message);
      throw new ServiceUnavailableException(`O backup no Google Drive falhou: ${message}`);
    } finally {
      if (tmpPath) await unlink(tmpPath).catch(() => undefined);
    }
  }

  /** Mantém só os DRIVE_KEEP mais recentes criados pelo sistema. */
  private async prune(token: string, folderId: string): Promise<void> {
    const files = await this.drive(() => listFiles(token, folderId, this.fetchFn));
    const old = files.filter((f) => f.name.startsWith('senspsi-backup-')).slice(DRIVE_KEEP);
    for (const f of old) await this.drive(() => trashFile(token, f.id, this.fetchFn));
  }

  private async alertFailure(message: string): Promise<void> {
    if (!this.email.enabled) return;
    for (const to of this.config.get('PLATFORM_ADMIN_EMAILS', { infer: true })) {
      await this.email.send(backupFailedMessage(to, message, new Date())).catch(() => undefined);
    }
  }

  // ------------------------------------------------------------ auxiliares

  private async connectedRow() {
    const row = await this.prisma.cloudBackup.findUnique({ where: { id: ID } });
    if (!row?.refreshTokenEnc) throw new BadRequestException('Conecte o Google Drive primeiro');
    return { ...row, refreshTokenEnc: row.refreshTokenEnc };
  }

  private async accessToken(refreshTokenEnc: string): Promise<string> {
    const oauth = this.oauthConfig;
    if (!oauth) throw new Error('Client ID e Client Secret do Google não configurados');
    return this.drive(() => refreshAccessToken(oauth, this.decrypt(refreshTokenEnc), this.fetchFn));
  }

  /** Mensagens do Google com o contexto do Drive (as do cliente falam da conexão do Meet). */
  private async drive<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof GoogleApiError && error.needsReconnect) {
        throw new Error('A conexão com o Google Drive expirou ou foi removida. Conecte de novo no painel (Backups e chave).');
      }
      if (error instanceof GoogleApiError && error.status === 403) {
        throw new Error('O Google recusou (permissão, cota do Drive cheia ou API do Drive desligada no Google Cloud).');
      }
      throw error;
    }
  }

  private decrypt(payload: string): string {
    return decryptText(payload, this.key);
  }

  private async audit(email: string, action: string, target?: string, detail?: string): Promise<void> {
    await this.prisma.platformAuditLog.create({ data: { email, action, target: target?.slice(0, 120), detail: detail?.slice(0, 500) } });
  }
}
