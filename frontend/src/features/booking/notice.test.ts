import { describe, expect, it } from 'vitest';
import { buildBookingNotice } from './notice';

describe('buildBookingNotice', () => {
  it('monta os links do WhatsApp do profissional com a mensagem de cada situação', () => {
    const notice = buildBookingNotice({ phone: '(11) 98888-7777', professionalName: 'Ana Souza', patientName: ' Maria Lima ', when: 'quarta, 10 de dezembro às 14:00' });
    expect(notice?.paid.startsWith('https://wa.me/5511988887777?text=')).toBe(true);
    const paid = decodeURIComponent(notice!.paid.split('text=')[1]);
    expect(paid).toBe('Olá, Ana! Acabei de agendar um atendimento pelo site para quarta, 10 de dezembro às 14:00.\nNome: Maria Lima\nPagamento: já paguei pelo link.');
    expect(decodeURIComponent(notice!.later.split('text=')[1])).toContain('Pagamento: vou pagar depois.');
  });

  it('mantém o título (Dr./Dra.) no nome e ignora WhatsApp inválido', () => {
    const notice = buildBookingNotice({ phone: '11988887777', professionalName: 'Dra. Ana Souza', patientName: 'Maria', when: 'hoje' });
    expect(decodeURIComponent(notice!.later.split('text=')[1])).toMatch(/^Olá, Dra\. Ana Souza!/);
    expect(buildBookingNotice({ phone: '123', professionalName: 'Ana', patientName: 'Maria', when: 'hoje' })).toBeNull();
    expect(buildBookingNotice({ phone: null, professionalName: 'Ana', patientName: 'Maria', when: 'hoje' })).toBeNull();
  });
});
