import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hkdfSync } from 'node:crypto';
import { decryptText, encryptText } from '../common/crypto';
import { checkEnvConsistency, Env, envSchema } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { EDITABLE_SETTINGS, LOCKED_SETTINGS, SettingDefinition } from './settings.definitions';

const EDITABLE = new Map(EDITABLE_SETTINGS.map((d) => [d.key as string, d]));
/** Outras instâncias da API (se houver) leem as mudanças do banco neste intervalo. */
const RELOAD_MS = 60_000;

export interface SettingView extends SettingDefinition {
  /** De onde vem o valor em uso: painel, variável do Railway ou nenhum. */
  source: 'panel' | 'railway' | 'none';
  /** Valor em uso (segredos: só "••••1234"). */
  display: string | null;
  updatedAt: string | null;
}

/**
 * Configurações do sistema: o valor salvo no painel da plataforma vale no lugar da variável do Railway.
 * Os serviços leem por aqui (get) em vez do ConfigService, então uma mudança vale na hora, sem publicar de novo.
 */
@Injectable()
export class SettingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SettingsService.name);
  private readonly key: Buffer;
  /** Valores do painel, já validados. */
  private overrides = new Map<string, { value: unknown; raw: string; updatedAt: Date }>();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {
    const recordsKey = Buffer.from(config.get('RECORDS_ENCRYPTION_KEY', { infer: true }), 'base64');
    this.key = Buffer.from(hkdfSync('sha256', recordsKey, Buffer.alloc(0), 'platform-settings', 32));
  }

  async onModuleInit(): Promise<void> {
    await this.reload();
    this.timer = setInterval(() => void this.reload().catch((e: Error) => this.logger.error(e.message)), RELOAD_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Mesmo uso do ConfigService.get: valor do painel, senão a variável do Railway. */
  get<K extends keyof Env>(key: K, _options?: { infer: true }): Env[K] {
    const override = this.overrides.get(key);
    if (override) return override.value as Env[K];
    return this.config.get(key, { infer: true });
  }

  async reload(): Promise<void> {
    const rows = await this.prisma.platformSetting.findMany();
    const next = new Map<string, { value: unknown; raw: string; updatedAt: Date }>();
    for (const row of rows) {
      if (!EDITABLE.has(row.key)) continue;
      try {
        const raw = decryptText(row.valueEnc, this.key);
        const parsed = parseValue(row.key as keyof Env, raw);
        if (parsed.ok) next.set(row.key, { value: parsed.value, raw, updatedAt: row.updatedAt });
      } catch (error) {
        this.logger.error(`Configuração ${row.key} ilegível no banco; usando a do Railway`, error as Error);
      }
    }
    this.overrides = next;
  }

  list(): { editable: SettingView[]; locked: { key: string; label: string; configured: boolean }[] } {
    const editable = EDITABLE_SETTINGS.map((def): SettingView => {
      const override = this.overrides.get(def.key);
      const value = this.get(def.key);
      const text = toText(value);
      const source = override ? 'panel' : text ? 'railway' : 'none';
      return {
        ...def,
        source,
        display: text ? (def.secret ? `••••${text.slice(-4)}` : text) : null,
        updatedAt: override ? override.updatedAt.toISOString() : null,
      };
    });
    const locked = LOCKED_SETTINGS.map(({ key, label }) => ({ key, label, configured: !!toText(this.config.get(key, { infer: true })) }));
    return { editable, locked };
  }

  /**
   * Salva vários valores de uma vez (ex.: Client ID e Secret juntos). null = voltar à variável do Railway.
   * Tudo é validado com as mesmas regras da inicialização antes de gravar. Devolve as chaves mudadas.
   */
  async update(values: Record<string, string | null>, userId: string): Promise<string[]> {
    const changes = Object.entries(values);
    if (changes.length === 0) throw new BadRequestException('Nada para salvar');
    const merged = this.effective();
    for (const [key, raw] of changes) {
      const def = EDITABLE.get(key);
      if (!def) throw new BadRequestException(`A configuração ${key} não pode ser mudada pelo painel`);
      if (raw === null) {
        (merged as Record<string, unknown>)[key] = this.config.get(def.key, { infer: true });
        continue;
      }
      if (raw.length > 4000) throw new BadRequestException(`${def.label}: valor grande demais`);
      const parsed = parseValue(def.key, raw);
      if (!parsed.ok) throw new BadRequestException(`${def.label}: ${parsed.message}`);
      (merged as Record<string, unknown>)[key] = parsed.value;
    }
    try {
      checkEnvConsistency(merged);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }

    await this.prisma.$transaction(
      changes.map(([key, raw]) =>
        raw === null
          ? this.prisma.platformSetting.deleteMany({ where: { key } })
          : this.prisma.platformSetting.upsert({
              where: { key },
              create: { key, valueEnc: encryptText(raw.trim(), this.key), updatedById: userId },
              update: { valueEnc: encryptText(raw.trim(), this.key), updatedById: userId },
            }),
      ),
    );
    await this.reload();
    return changes.map(([key]) => key);
  }

  /** Configuração completa em uso (Railway + painel). */
  private effective(): Env {
    const env = {} as Record<string, unknown>;
    for (const key of Object.keys(envSchema.shape) as (keyof Env)[]) env[key] = this.get(key);
    return env as unknown as Env;
  }
}

function parseValue(key: keyof Env, raw: string): { ok: true; value: unknown } | { ok: false; message: string } {
  const schema = envSchema.shape[key];
  const result = schema.safeParse(raw.trim());
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, message: result.error.issues[0]?.message ?? 'valor inválido' };
}

function toText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}
