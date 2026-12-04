import { describe, expect, it } from '@jest/globals';
import { exampleValues, Placeholder, renderTemplate, TEMPLATE_DEFS, TEMPLATE_KEYS, TemplateKey, unknownPlaceholders } from './wa-templates';
import { brPhoneVariants, describeWhen, formatPhoneBR, jidPhone, MessageContext, parseReply, phoneKey, templateValues } from './wa-text';

describe('parseReply', () => {
  it.each([
    ['1', 1],
    [' 1 ', 1],
    ['1 - confirmar', 1],
    ['1.', 1],
    ['Sim', 1],
    ['confirmo', 1],
    ['Confirmado!', 1],
    ['2', 2],
    ['cancelar', 2],
    ['Não vou conseguir', 2],
    ['3', 3],
    ['Remarcar por favor', 3],
    ['reagendar', 3],
  ])('"%s" → %s', (text, expected) => {
    expect(parseReply(text)).toBe(expected);
  });

  it.each(['oi', '12', '123', 'bom dia, tudo bem?', '', '4', 'sim, mas queria saber se posso levar meu filho junto na sessão de amanhã'])(
    '"%s" não é uma opção',
    (text) => {
      expect(parseReply(text)).toBeNull();
    },
  );
});

describe('telefones', () => {
  it('procura com e sem o nono dígito', () => {
    expect(brPhoneVariants('5532999582048')).toEqual(['5532999582048', '553299582048']);
    expect(brPhoneVariants('553299582048')).toEqual(['553299582048', '5532999582048']);
  });

  it('compara números com ou sem o nono dígito', () => {
    expect(phoneKey('5532999582048')).toBe(phoneKey('553299582048'));
    expect(phoneKey('5532999582048')).not.toBe(phoneKey('5511999582048'));
  });

  it('lê o número do endereço do WhatsApp', () => {
    expect(jidPhone('5532999582048@s.whatsapp.net')).toBe('5532999582048');
    expect(jidPhone('5532999582048:12@s.whatsapp.net')).toBe('5532999582048');
    expect(jidPhone('12345@lid')).toBeNull();
    expect(formatPhoneBR('5532999582048')).toBe('(32) 99958-2048');
  });
});

describe('textos padrão', () => {
  const tz = 'America/Sao_Paulo';
  // 05/12/2026 14:30 em São Paulo (UTC-3)
  const startsAt = new Date('2026-12-05T17:30:00Z');
  const now = new Date('2026-12-04T15:00:00Z');
  const ctx: MessageContext = {
    patientName: 'Ana Beatriz Souza',
    clinicName: 'Clínica Bem Viver',
    professionalName: 'Dra. Paula',
    contactPhone: '32999582048',
    when: describeWhen(startsAt, tz, now),
  };
  /** Monta todas as versões padrão de uma mensagem. */
  const all = (key: TemplateKey, c: MessageContext, options: 'full' | 'short' = 'full') =>
    TEMPLATE_DEFS[key].defaults.map((t) => renderTemplate(t, templateValues(c, options)));

  it('descreve o dia em relação a hoje', () => {
    expect(describeWhen(startsAt, tz, now)).toEqual({ day: 'amanhã (sábado, 05/12)', date: '05/12', time: '14:30' });
    expect(describeWhen(startsAt, tz, new Date('2026-12-05T10:00:00Z')).day).toBe('hoje');
    expect(describeWhen(startsAt, tz, new Date('2026-12-01T10:00:00Z')).day).toBe('sábado, 05/12');
  });

  it('lembrete de 24h pede a resposta só quando ainda não confirmou', () => {
    for (const asking of all('REMINDER_24H', { ...ctx, askConfirmation: true })) {
      expect(asking).toContain('Ana!');
      expect(asking).toContain('amanhã (sábado, 05/12) às 14:30');
      expect(asking).toContain('*1* - Confirmar');
      expect(asking).toContain('(32) 99958-2048');
      expect(asking).not.toMatch(/\{[a-z_]+\}/);
      expect(asking).not.toMatch(/\n{3}/);
    }
    for (const text of all('REMINDER_24H', ctx)) expect(text).not.toContain('Confirmar');
    expect(all('REMINDER_2H', { ...ctx, askConfirmation: true }, 'short')[0]).toContain('Responda *1*');
  });

  it('sessão online leva o link da sala', () => {
    expect(all('REMINDER_2H', { ...ctx, meetingUrl: 'https://meet.google.com/abc-defg-hij' })[0]).toContain('https://meet.google.com/abc-defg-hij');
    expect(all('REMINDER_2H', ctx)[0]).not.toContain('meet.google');
  });

  it('agendamento em repetição conta as próximas sessões', () => {
    expect(all('BOOKED', { ...ctx, moreInSeries: 3 })[0]).toContain('próximas 3 sessões');
    expect(all('BOOKED', ctx)[0]).not.toContain('próximas');
  });

  it('cancelamento, aniversário e respostas', () => {
    expect(all('CANCELED_SERIES', ctx)[0]).toContain('e as seguintes');
    for (const text of all('BIRTHDAY', ctx)) {
      expect(text).toContain('Ana');
      expect(text).toContain('Clínica Bem Viver');
    }
    expect(all('REPLY_CONFIRMED', ctx)[0]).toContain('confirmada');
    expect(all('REPLY_CANCELED', ctx)[0]).toContain('cancelada');
    expect(all('REPLY_RESCHEDULE', ctx)[0]).toContain('remarcar');
    expect(all('AUTOMATED_NOTICE', ctx)[0]).toContain('(32) 99958-2048');
  });

  it('cobrança leva o link e os valores', () => {
    const [text] = all('PAYMENT', { ...ctx, paymentUrl: 'https://x.test/pagar/abc', pixCents: 20000, cardCents: 21049 });
    expect(text).toContain('https://x.test/pagar/abc');
    expect(text).toContain('PIX: R$ 200,00');
    expect(text).toContain('Cartão: R$ 210,49');
    const [same] = all('PAYMENT', { ...ctx, paymentUrl: 'https://x.test/pagar/abc', pixCents: 15000, cardCents: 15000 });
    expect(same).toContain('Valor: R$ 150,00 (PIX ou cartão)');
  });

  it('mensalidade lista as sessões do mês; pacote diz quantas sessões', () => {
    const charge = { ...ctx, when: undefined, paymentUrl: 'https://x.test/pagar/m', pixCents: 60000, cardCents: 60000 };
    const [monthly] = all('MONTHLY_CHARGE', { ...charge, month: 'dezembro', sessionDates: ['03/12', '10/12', '17/12'] });
    expect(monthly).toContain('suas sessões de dezembro com Dra. Paula');
    expect(monthly).toContain('3 sessões: 03/12, 10/12 e 17/12');
    expect(monthly).toContain('https://x.test/pagar/m');
    const [one] = all('MONTHLY_CHARGE', { ...charge, month: 'dezembro', sessionDates: ['03/12'] });
    expect(one).toContain('1 sessão: 03/12');
    const [pkg] = all('PACKAGE_CHARGE', { ...charge, packageSessions: 4 });
    expect(pkg).toContain('pacote de 4 sessões com Dra. Paula');
    expect(pkg).toContain('Valor: R$ 600,00 (PIX ou cartão)');
  });

  it('formulário leva o nome e o link', () => {
    for (const text of all('FORM_LINK', { ...ctx, when: undefined, formTitle: 'Questionário PHQ-9', formUrl: 'https://x.test/formulario/abc' })) {
      expect(text).toContain('Dra. Paula');
      expect(text).toContain('*Questionário PHQ-9*');
      expect(text).toContain('https://x.test/formulario/abc');
      expect(text).not.toMatch(/\{\w+\}/);
    }
  });

  it('aprovação, lista de espera e link do paciente levam o link pessoal', () => {
    const portal = { ...ctx, portalUrl: 'https://x.test/paciente/abc' };
    for (const key of ['BOOKING_APPROVED', 'WAITLIST_OFFER', 'PORTAL_LINK'] as const) {
      for (const text of all(key, portal)) {
        expect(text).toContain('https://x.test/paciente/abc');
        expect(text).not.toMatch(/\{\w+\}/);
      }
    }
    expect(all('WAITLIST_OFFER', portal)[0]).toContain('amanhã (sábado, 05/12) às 14:30');
    for (const key of ['BOOKING_PENDING', 'BOOKING_DECLINED'] as const) {
      for (const text of all(key, ctx)) {
        expect(text).toContain('Dra. Paula');
        expect(text).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it('aviso ao profissional traz o paciente, o celular e a situação', () => {
    const [text] = all('PRO_NEW_BOOKING', { ...ctx, patientPhone: '11966661234', situation: 'Pagamento: vai pagar depois.' });
    expect(text).toContain('*Ana Beatriz Souza*');
    expect(text).toContain('amanhã (sábado, 05/12) às 14:30');
    expect(text).toContain('Celular: (11) 96666-1234');
    expect(text).toContain('Pagamento: vai pagar depois.');
    expect(text).not.toMatch(/\{\w+\}/);
    // Sem situação (sessão sem valor), o bloco some sem deixar linhas vazias.
    expect(all('PRO_NEW_BOOKING', { ...ctx, patientPhone: '11966661234' })[0]).not.toMatch(/\n{3}/);
  });

  it('sem telefone da clínica, o bloco de contato some sem deixar linha vazia', () => {
    const text = all('CANCELED', { ...ctx, contactPhone: null })[0];
    expect(text).not.toContain('Para falar');
    expect(text).toBe(text.trim());
  });
});

describe('modelos', () => {
  it('padrões só usam campos permitidos e têm os obrigatórios', () => {
    for (const key of TEMPLATE_KEYS) {
      for (const text of TEMPLATE_DEFS[key].defaults) {
        expect(unknownPlaceholders(key, text)).toEqual([]);
        for (const req of TEMPLATE_DEFS[key].required ?? []) expect(text).toContain(`{${req}}`);
      }
    }
  });

  it('acusa campo desconhecido', () => {
    expect(unknownPlaceholders('BIRTHDAY', 'Oi {nome}, sua sessão é {hora} {nome_completo}')).toEqual(['hora', 'nome_completo']);
  });

  it('troca os campos e mantém o que não é campo', () => {
    expect(renderTemplate('Oi {nome}!\n\n\n\n{contato}\n{x}', { nome: 'Ana', contato: '' } as Partial<Record<Placeholder, string>>)).toBe('Oi Ana!\n\n{x}');
    expect(renderTemplate('{nome} {hora}', exampleValues())).toBe('Ana 14:30');
  });
});
