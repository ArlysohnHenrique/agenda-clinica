import { describe, expect, it } from '@jest/globals';
import {
  automatedNoticeText,
  birthdayText,
  bookedText,
  brPhoneVariants,
  canceledText,
  describeWhen,
  formatPhoneBR,
  jidPhone,
  parseReply,
  phoneKey,
  reminder24hText,
  reminder2hText,
  replyAckText,
} from './wa-text';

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

describe('textos', () => {
  const tz = 'America/Sao_Paulo';
  // 05/12/2026 14:30 em São Paulo (UTC-3)
  const startsAt = new Date('2026-12-05T17:30:00Z');
  const now = new Date('2026-12-04T15:00:00Z');
  const ctx = {
    patientName: 'Ana Beatriz Souza',
    clinicName: 'Clínica Bem Viver',
    professionalName: 'Dra. Paula',
    contactPhone: '32999582048',
    when: describeWhen(startsAt, tz, now),
    variant: 0,
  };

  it('descreve o dia em relação a hoje', () => {
    expect(describeWhen(startsAt, tz, now)).toEqual({ day: 'amanhã (sábado, 05/12)', date: '05/12', time: '14:30' });
    expect(describeWhen(startsAt, tz, new Date('2026-12-05T10:00:00Z')).day).toBe('hoje');
    expect(describeWhen(startsAt, tz, new Date('2026-12-01T10:00:00Z')).day).toBe('sábado, 05/12');
  });

  it('lembrete de 24h pede a resposta só quando ainda não confirmou', () => {
    const asking = reminder24hText({ ...ctx, askConfirmation: true });
    expect(asking).toContain('Ana!');
    expect(asking).toContain('amanhã (sábado, 05/12) às 14:30');
    expect(asking).toContain('*1* - Confirmar');
    expect(asking).toContain('(32) 99958-2048');
    expect(reminder24hText({ ...ctx, askConfirmation: false })).not.toContain('Confirmar');
  });

  it('sessão online leva o link da sala', () => {
    expect(reminder2hText({ ...ctx, meetingUrl: 'https://meet.google.com/abc-defg-hij' })).toContain('https://meet.google.com/abc-defg-hij');
    expect(reminder2hText(ctx)).not.toContain('meet.google');
  });

  it('agendamento em repetição conta as próximas sessões', () => {
    expect(bookedText({ ...ctx, moreInSeries: 3 })).toContain('próximas 3 sessões');
    expect(bookedText(ctx)).not.toContain('próximas');
  });

  it('cancelamento, aniversário e respostas', () => {
    expect(canceledText({ ...ctx, wholeSeries: true })).toContain('e as seguintes');
    expect(birthdayText(ctx)).toContain('Ana');
    expect(birthdayText(ctx)).toContain('Clínica Bem Viver');
    expect(replyAckText(1, ctx)).toContain('confirmada');
    expect(replyAckText(2, ctx)).toContain('cancelada');
    expect(replyAckText(3, ctx)).toContain('remarcar');
    expect(automatedNoticeText('Clínica Bem Viver', '32999582048')).toContain('(32) 99958-2048');
  });
});
