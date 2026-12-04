import { describe, expect, it } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import type { Env } from '../config/env';
import type { SettingsService } from '../settings/settings.service';
import { EmailService } from './email.service';

function service(env: Partial<Env>, response = new Response('{}', { status: 201 })) {
  const config = { get: (key: keyof Env) => env[key] } as unknown as SettingsService;
  const email = new EmailService(config);
  const calls: { url: string; init: RequestInit }[] = [];
  email.fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return response;
  }) as unknown as typeof fetch;
  return { email, calls };
}

const message = { to: 'dra@clinica.com', subject: 'Assunto', text: 'Texto', html: '<p>Texto</p>' };

describe('EmailService', () => {
  it('none: desligado e não envia nada', async () => {
    const { email, calls } = service({ EMAIL_PROVIDER: 'none' });
    expect(email.enabled).toBe(false);
    await email.send(message);
    expect(calls).toHaveLength(0);
  });

  it('brevo: chama a API com a chave, o remetente e o destinatário', async () => {
    const { email, calls } = service({ EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'xkeysib-teste', EMAIL_FROM: 'sistema@clinica.com', EMAIL_FROM_NAME: 'Agenda Clínica' });
    await email.send(message);
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(new Headers(calls[0].init.headers).get('api-key')).toBe('xkeysib-teste');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      sender: { name: 'Agenda Clínica', email: 'sistema@clinica.com' },
      to: [{ email: 'dra@clinica.com' }],
      subject: 'Assunto',
      textContent: 'Texto',
      htmlContent: '<p>Texto</p>',
    });
  });

  it('brevo: erro da API vira uma mensagem amigável', async () => {
    const { email } = service({ EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: 'x', EMAIL_FROM: 'a@b.com' }, new Response('{"message":"unauthorized"}', { status: 401 }));
    await expect(email.send(message)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
