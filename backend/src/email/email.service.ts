import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type FetchFn = typeof fetch;

/**
 * Envio de e-mails do sistema (por enquanto, só a confirmação do cadastro).
 * - none: sem envio (o cadastro não pede confirmação de e-mail).
 * - log: escreve o e-mail no log do servidor, para desenvolvimento.
 * - brevo: envia pela API da Brevo (plano gratuito: 300 e-mails por dia; não exige domínio próprio).
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  /** Substituível nos testes. */
  fetchFn: FetchFn = fetch;
  /** Nos testes, guarda os e-mails "enviados" no modo log. */
  readonly outbox: EmailMessage[] = [];

  /** Configurações lidas a cada uso: podem ser mudadas pelo painel da plataforma. */
  constructor(private readonly config: SettingsService) {}

  get enabled(): boolean {
    return this.config.get('EMAIL_PROVIDER', { infer: true }) !== 'none';
  }

  async send(message: EmailMessage): Promise<void> {
    const provider = this.config.get('EMAIL_PROVIDER', { infer: true });
    if (provider === 'none') return;
    if (provider === 'log') {
      this.outbox.push(message);
      this.logger.log(`E-mail para ${message.to}: ${message.subject}\n${message.text}`);
      return;
    }

    let res: Response;
    try {
      res = await this.fetchFn('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': this.config.get('BREVO_API_KEY', { infer: true }) ?? '',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: this.config.get('EMAIL_FROM_NAME', { infer: true }), email: this.config.get('EMAIL_FROM', { infer: true }) },
          to: [{ email: message.to }],
          subject: message.subject,
          textContent: message.text,
          htmlContent: message.html,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ServiceUnavailableException('Não foi possível enviar o e-mail agora. Tente de novo em instantes.');
    }
    if (!res.ok) {
      this.logger.error(`Brevo recusou o envio (${res.status}): ${(await res.text()).slice(0, 300)}`);
      throw new ServiceUnavailableException('Não foi possível enviar o e-mail agora. Tente de novo em instantes.');
    }
  }
}
