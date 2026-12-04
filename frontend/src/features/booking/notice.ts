import { toWhatsAppNumber } from '@/lib/format';

/** Links do WhatsApp para o paciente avisar o profissional que agendou: depois de pagar ou pagando depois. */
export interface BookingNotice {
  professionalName: string;
  paid: string;
  later: string;
}

const KEY = (token: string) => `aviso-agendamento:${token}`;

/** Mensagens prontas para o WhatsApp do profissional. Sem WhatsApp válido, null. */
export function buildBookingNotice(input: { phone: string | null; professionalName: string; patientName: string; when: string }): BookingNotice | null {
  const number = input.phone ? toWhatsAppNumber(input.phone) : null;
  if (!number) return null;
  // "Ana Souza" → "Ana"; com título, o nome inteiro ("Dra. Ana Souza").
  const first = input.professionalName.split(' ')[0];
  const greeting = /^Dra?\.$/.test(first) ? input.professionalName : first;
  const base = `Olá, ${greeting}! Acabei de agendar um atendimento pelo site para ${input.when}.\nNome: ${input.patientName.trim()}`;
  const link = (text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
  return {
    professionalName: input.professionalName,
    paid: link(`${base}\nPagamento: já paguei pelo link.`),
    later: link(`${base}\nPagamento: vou pagar depois.`),
  };
}

/** Guarda o aviso na aba até o paciente voltar do Mercado Pago (sessionStorage: some ao fechar a aba). */
export function saveBookingNotice(token: string, notice: BookingNotice): void {
  try {
    sessionStorage.setItem(KEY(token), JSON.stringify(notice));
  } catch {
    // Navegação privada sem armazenamento: o paciente só não é levado ao WhatsApp depois de pagar.
  }
}

export function loadBookingNotice(token: string): BookingNotice | null {
  try {
    const raw = sessionStorage.getItem(KEY(token));
    const parsed = raw ? (JSON.parse(raw) as BookingNotice) : null;
    // Só links do WhatsApp: o valor vem do armazenamento do navegador.
    return parsed && [parsed.paid, parsed.later].every((u) => typeof u === 'string' && u.startsWith('https://wa.me/')) ? parsed : null;
  } catch {
    return null;
  }
}

/** Marca que o paciente já foi levado ao WhatsApp (para não abrir de novo a cada visita à página). */
export function markNoticeSent(token: string): boolean {
  try {
    const key = `${KEY(token)}:enviado`;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, '1');
    return true;
  } catch {
    return false;
  }
}
