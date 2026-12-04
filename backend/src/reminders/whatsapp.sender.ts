import { Injectable, Logger } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';

export interface ReminderMessage {
  /** Telefone no formato internacional, só dígitos (ex.: 5511987654321). */
  to: string;
  /** Valores das variáveis do modelo, na ordem: {{1}} nome, {{2}} data, {{3}} hora, {{4}} clínica. */
  params: [string, string, string, string];
}

/**
 * Envio pela API oficial do WhatsApp (Cloud API da Meta), usando um modelo de mensagem aprovado.
 * Fora de uma conversa iniciada pelo paciente, a Meta só permite mensagens por modelo (template).
 */
@Injectable()
export class WhatsAppSender {
  private readonly logger = new Logger(WhatsAppSender.name);

  /** Configurações lidas a cada uso: podem ser mudadas pelo painel da plataforma. */
  constructor(private readonly config: SettingsService) {}

  get enabled(): boolean {
    return this.config.get('WHATSAPP_PROVIDER', { infer: true }) === 'meta';
  }

  async send(message: ReminderMessage): Promise<void> {
    if (!this.enabled) throw new Error('Envio de WhatsApp desativado');

    const version = this.config.get('WHATSAPP_API_VERSION', { infer: true });
    const phoneNumberId = this.config.get('WHATSAPP_PHONE_NUMBER_ID', { infer: true });
    const url = `https://graph.facebook.com/${encodeURIComponent(version!)}/${encodeURIComponent(phoneNumberId!)}/messages`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.get('WHATSAPP_ACCESS_TOKEN', { infer: true })}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: message.to,
        type: 'template',
        template: {
          name: this.config.get('WHATSAPP_TEMPLATE_NAME', { infer: true }),
          language: { code: this.config.get('WHATSAPP_TEMPLATE_LANGUAGE', { infer: true }) },
          components: [{ type: 'body', parameters: message.params.map((text) => ({ type: 'text', text })) }],
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      // O corpo do erro pode conter dados da conta; registramos só o status.
      this.logger.warn(`WhatsApp respondeu ${response.status}`);
      throw new Error(`WhatsApp respondeu ${response.status}`);
    }
  }
}

/** Converte um telefone brasileiro (com DDD) para o formato internacional exigido pela API. */
export function toInternationalBR(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (/^55\d{10,11}$/.test(digits)) return digits;
  if (/^\d{10,11}$/.test(digits)) return `55${digits}`;
  return null;
}
