import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { WASocket } from 'baileys';
import { hkdfSync } from 'node:crypto';
import QRCode from 'qrcode';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { loadBaileys } from './baileys.loader';
import { clearDbAuthState, useDbAuthState } from './wa-auth.store';
import { brPhoneVariants } from './wa-text';

export type WaState = 'off' | 'connecting' | 'qr' | 'open';

export interface WaStatus {
  state: WaState;
  /** QR Code (imagem) enquanto espera a leitura pelo celular. */
  qr: string | null;
  /** Número conectado (só dígitos). */
  phone: string | null;
  connectedAt: string | null;
  lastError: string | null;
}

export interface InboundMessage {
  /** Endereços de quem escreveu (o WhatsApp pode mandar o número e um identificador interno). */
  jids: string[];
  text: string;
}

/** Biblioteca do WhatsApp sem registro próprio: avisos e erros vão para o log do sistema, o resto é descartado. */
function quietLogger(log: Logger) {
  const logger = {
    level: 'warn',
    child: () => logger,
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: (obj: unknown, msg?: string) => log.debug(`baileys: ${msg ?? ''} ${obj instanceof Error ? obj.message : ''}`.trim()),
  };
  return logger;
}

/**
 * Conexão do WhatsApp da plataforma, embutida na própria API (sem serviço extra).
 * Funciona como o WhatsApp Web: lê-se o QR Code uma vez e a sessão fica salva no banco.
 * Uma única instância da API deve rodar com o WhatsApp ligado (duas disputariam a mesma sessão).
 */
@Injectable()
export class WaConnectionService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('WhatsApp');
  private readonly key: Buffer;
  private sock?: WASocket;
  private state: WaState = 'off';
  private qr: string | null = null;
  private phone: string | null = null;
  private connectedAt: Date | null = null;
  private lastError: string | null = null;
  private stopping = false;
  private attempts = 0;
  private reconnectTimer?: NodeJS.Timeout;
  private onInbound?: (message: InboundMessage) => Promise<void>;
  /** Número → endereço no WhatsApp (ou null se não tem WhatsApp). */
  private readonly jidCache = new Map<string, string | null>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<Env, true>,
  ) {
    const recordsKey = Buffer.from(config.get('RECORDS_ENCRYPTION_KEY', { infer: true }), 'base64');
    this.key = Buffer.from(hkdfSync('sha256', recordsKey, Buffer.alloc(0), 'whatsapp-auth', 32));
  }

  async onModuleInit(): Promise<void> {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    // Volta a conectar sozinho depois de cada publicação, se já havia um número conectado.
    if (this.settings.get('WHATSAPP_PROVIDER', { infer: true }) !== 'baileys') return;
    const paired = await this.prisma.whatsAppAuth.findUnique({ where: { key: 'creds' }, select: { key: true } });
    if (paired) void this.start().catch((e: Error) => this.fail(e));
  }

  onApplicationShutdown(): void {
    this.stopping = true;
    clearTimeout(this.reconnectTimer);
    this.sock?.end(undefined);
  }

  /** Quem trata as respostas dos pacientes (registrado pelo WaOutboxService). */
  setInboundHandler(handler: (message: InboundMessage) => Promise<void>): void {
    this.onInbound = handler;
  }

  get isOpen(): boolean {
    return this.state === 'open' && !!this.sock;
  }

  status(): WaStatus {
    return { state: this.state, qr: this.qr, phone: this.phone, connectedAt: this.connectedAt?.toISOString() ?? null, lastError: this.lastError };
  }

  /** Conecta (ou mostra o QR Code para conectar). */
  async start(): Promise<void> {
    if (this.sock) return;
    this.stopping = false;
    clearTimeout(this.reconnectTimer);
    this.state = 'connecting';
    this.lastError = null;

    const baileys = await loadBaileys();
    const { state: auth, saveCreds } = await useDbAuthState(this.prisma, this.key, baileys);
    const logger = quietLogger(this.logger);
    const version = await baileys
      .fetchLatestBaileysVersion()
      .then((v) => v.version)
      .catch(() => undefined);

    const sock = baileys.makeWASocket({
      auth: { creds: auth.creds, keys: baileys.makeCacheableSignalKeyStore(auth.keys, logger) },
      logger,
      ...(version && { version }),
      browser: baileys.Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      generateHighQualityLinkPreview: false,
    });
    this.sock = sock;
    const paired = !!auth.creds.me;

    sock.ev.on('creds.update', () => void saveCreds().catch((e: Error) => this.logger.warn(`Falha ao salvar a sessão: ${e.message}`)));

    sock.ev.on('connection.update', (update) => {
      if (update.qr) {
        void QRCode.toDataURL(update.qr, { margin: 1, width: 280 }).then((url) => {
          if (this.sock === sock) {
            this.qr = url;
            this.state = 'qr';
          }
        });
      }
      if (update.connection === 'open') {
        this.state = 'open';
        this.qr = null;
        this.attempts = 0;
        this.lastError = null;
        this.connectedAt = new Date();
        this.phone = sock.user?.id ? sock.user.id.split(':')[0].split('@')[0] : null;
        this.logger.log('WhatsApp conectado');
      }
      if (update.connection === 'close') {
        if (this.sock !== sock) return;
        this.sock = undefined;
        this.qr = null;
        const code = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        void this.handleClose(code, paired || !!auth.creds.me, baileys.DisconnectReason);
      }
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify' || !this.onInbound) return;
      for (const m of messages) {
        if (m.key.fromMe) continue;
        const text = m.message?.conversation ?? m.message?.extendedTextMessage?.text;
        const jids = [m.key.remoteJid, m.key.remoteJidAlt].filter((j): j is string => !!j && !j.endsWith('@g.us') && !j.endsWith('@broadcast'));
        if (!text || jids.length === 0) continue;
        void this.onInbound({ jids, text }).catch((e: Error) => this.logger.warn(`Falha ao tratar resposta: ${e.message}`));
      }
    });
  }

  private async handleClose(code: number | undefined, paired: boolean, reasons: { loggedOut: number; restartRequired: number }): Promise<void> {
    this.connectedAt = null;
    if (this.stopping) {
      this.state = 'off';
      return;
    }
    if (code === reasons.loggedOut) {
      // Desconectado pelo celular (Aparelhos conectados → Sair): a sessão não vale mais.
      await clearDbAuthState(this.prisma);
      this.state = 'off';
      this.phone = null;
      this.lastError = 'O WhatsApp foi desconectado pelo celular. Conecte de novo pelo QR Code.';
      this.logger.warn('WhatsApp desconectado pelo celular');
      return;
    }
    if (!paired && code !== reasons.restartRequired) {
      // QR Code não foi lido a tempo: para de tentar até alguém clicar em Conectar de novo.
      this.state = 'off';
      this.lastError = 'O QR Code expirou. Clique em Conectar para gerar outro.';
      return;
    }
    // Queda de conexão (ou reinício pedido logo depois de ler o QR Code): tenta de novo, cada vez esperando mais.
    this.state = 'connecting';
    const delay = code === reasons.restartRequired ? 500 : Math.min(60_000, 2_000 * 2 ** this.attempts++);
    if (this.attempts > 3) this.lastError = 'Conexão instável; tentando reconectar.';
    this.reconnectTimer = setTimeout(() => void this.start().catch((e: Error) => this.fail(e)), delay);
    this.reconnectTimer.unref();
  }

  /** Desconecta e apaga a sessão (o celular deixa de aparecer em "Aparelhos conectados"). */
  async logout(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.reconnectTimer);
    const sock = this.sock;
    this.sock = undefined;
    if (sock) {
      await sock.logout().catch(() => undefined);
      sock.end(undefined);
    }
    await clearDbAuthState(this.prisma);
    this.state = 'off';
    this.qr = null;
    this.phone = null;
    this.connectedAt = null;
    this.lastError = null;
    this.jidCache.clear();
  }

  /** Endereço do WhatsApp de um número brasileiro (com ou sem o nono dígito), ou null se não tem WhatsApp. */
  async resolveJid(international: string): Promise<string | null> {
    if (this.jidCache.has(international)) return this.jidCache.get(international)!;
    const sock = this.requireSocket();
    let jid: string | null = null;
    for (const candidate of brPhoneVariants(international)) {
      const [found] = (await sock.onWhatsApp(candidate)) ?? [];
      if (found?.exists) {
        jid = found.jid;
        break;
      }
    }
    this.jidCache.set(international, jid);
    return jid;
  }

  /** Envia um texto simulando digitação (mensagens instantâneas em sequência chamam atenção do WhatsApp). */
  async sendText(jid: string, text: string): Promise<void> {
    const sock = this.requireSocket();
    await sock.presenceSubscribe(jid).catch(() => undefined);
    await sock.sendPresenceUpdate('composing', jid).catch(() => undefined);
    await sleep(1_000 + Math.min(4_000, text.length * 15));
    await sock.sendPresenceUpdate('paused', jid).catch(() => undefined);
    await sock.sendMessage(jid, { text });
  }

  private requireSocket(): WASocket {
    if (!this.sock || this.state !== 'open') throw new Error('WhatsApp não está conectado');
    return this.sock;
  }

  private fail(error: Error): void {
    this.sock = undefined;
    this.state = 'off';
    this.lastError = `Não foi possível conectar: ${error.message}`.slice(0, 200);
    this.logger.warn(this.lastError);
  }
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
