import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  MAX_TEMPLATE_LENGTH,
  MAX_VARIANTS,
  PLACEHOLDERS,
  renderTemplate,
  TEMPLATE_DEFS,
  TEMPLATE_KEYS,
  TemplateKey,
  unknownPlaceholders,
  type Placeholder,
} from './wa-templates';

/** Outras instâncias da API (se houver) leem as mudanças do banco neste intervalo. */
const RELOAD_MS = 60_000;

export interface TemplateView {
  key: TemplateKey;
  label: string;
  description: string;
  placeholders: { key: Placeholder; label: string; example: string }[];
  required: Placeholder[];
  variants: string[];
  defaults: string[];
  custom: boolean;
  updatedAt: string | null;
}

/** Textos das mensagens automáticas: o editado no painel, ou o padrão do sistema. */
@Injectable()
export class WaTemplatesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('WhatsAppTextos');
  private custom = new Map<string, { variants: string[]; updatedAt: Date }>();
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    await this.reload();
    this.timer = setInterval(() => void this.reload().catch((e: Error) => this.logger.warn(e.message)), RELOAD_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async reload(): Promise<void> {
    const rows = await this.prisma.whatsAppTemplate.findMany();
    this.custom = new Map(rows.filter((r) => r.variants.length > 0).map((r) => [r.key, { variants: r.variants, updatedAt: r.updatedAt }]));
  }

  /** Monta o texto de uma mensagem, sorteando uma das versões. */
  render(key: TemplateKey, values: Partial<Record<Placeholder, string>>, pick = Math.random()): string {
    const variants = this.custom.get(key)?.variants ?? TEMPLATE_DEFS[key].defaults;
    return renderTemplate(variants[Math.floor(pick * variants.length) % variants.length], values);
  }

  list(): TemplateView[] {
    return TEMPLATE_KEYS.map((key) => {
      const def = TEMPLATE_DEFS[key];
      const custom = this.custom.get(key);
      return {
        key,
        label: def.label,
        description: def.description,
        placeholders: def.placeholders.map((p) => ({ key: p, ...PLACEHOLDERS[p] })),
        required: def.required ?? [],
        variants: custom?.variants ?? def.defaults,
        defaults: def.defaults,
        custom: !!custom,
        updatedAt: custom?.updatedAt.toISOString() ?? null,
      };
    });
  }

  async update(key: string, variants: string[], userId: string): Promise<TemplateView> {
    const k = this.assertKey(key);
    const clean = variants.map((v) => v.replace(/\r\n/g, '\n').trim()).filter(Boolean);
    if (clean.length === 0) throw new BadRequestException('Escreva o texto da mensagem.');
    if (clean.length > MAX_VARIANTS) throw new BadRequestException(`No máximo ${MAX_VARIANTS} versões por mensagem.`);
    for (const [i, text] of clean.entries()) {
      const where = clean.length > 1 ? ` (versão ${i + 1})` : '';
      if (text.length > MAX_TEMPLATE_LENGTH) throw new BadRequestException(`Texto longo demais${where}: no máximo ${MAX_TEMPLATE_LENGTH} caracteres.`);
      const unknown = unknownPlaceholders(k, text);
      if (unknown.length) {
        throw new BadRequestException(`Campo desconhecido${where}: ${unknown.map((u) => `{${u}}`).join(', ')}. Use só os campos da lista.`);
      }
      const missing = (TEMPLATE_DEFS[k].required ?? []).filter((p) => !text.includes(`{${p}}`));
      if (missing.length) throw new BadRequestException(`O texto${where} precisa ter ${missing.map((p) => `{${p}}`).join(', ')}.`);
    }
    await this.prisma.whatsAppTemplate.upsert({
      where: { key: k },
      create: { key: k, variants: clean, updatedById: userId },
      update: { variants: clean, updatedById: userId },
    });
    await this.reload();
    return this.list().find((t) => t.key === k)!;
  }

  async reset(key: string): Promise<TemplateView> {
    const k = this.assertKey(key);
    await this.prisma.whatsAppTemplate.deleteMany({ where: { key: k } });
    await this.reload();
    return this.list().find((t) => t.key === k)!;
  }

  private assertKey(key: string): TemplateKey {
    if (!(TEMPLATE_KEYS as readonly string[]).includes(key)) throw new BadRequestException('Mensagem desconhecida');
    return key as TemplateKey;
  }
}
