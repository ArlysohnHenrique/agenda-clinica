import { addDaysYmd, zonedParts } from '../common/timezone';
import type { Placeholder } from './wa-templates';
export { toInternationalBR } from '../reminders/whatsapp.sender';

/**
 * Dados das mensagens do WhatsApp (dia, hora, telefones) e leitura das respostas do paciente.
 * Os textos em si ficam nos modelos editáveis (wa-templates.ts).
 * Funções puras (sem banco), testadas em wa-text.spec.ts.
 */

export type ReplyChoice = 1 | 2 | 3;

/** "1", "1 - confirmar", "Sim", "confirmo"... → 1. Texto que não é uma das opções → null (alguém da clínica lê depois). */
export function parseReply(text: string): ReplyChoice | null {
  const t = text.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!t || t.length > 40) return null;
  const digit = /^([123])(\s|$|[.)\-!:,])/.exec(t)?.[1] ?? (/^[123]$/.test(t) ? t : null);
  if (digit) return Number(digit) as ReplyChoice;
  if (/^(sim|confirm(o|ado|ada|ar|ando)?|ok|okay|pode confirmar|estarei la|vou sim)\b/.test(t)) return 1;
  if (/^(cancel(a|ar|o|e|ado|ada)?|nao (vou|posso|poderei)|desmarc)/.test(t)) return 2;
  if (/^(remarc|reagend|mudar (o )?horario|trocar (o )?horario)/.test(t)) return 3;
  return null;
}

/**
 * Celulares antigos no WhatsApp às vezes estão sem o nono dígito (55 32 9958-2048 em vez de 55 32 99958-2048).
 * Devolve as duas formas para procurar qual existe.
 */
export function brPhoneVariants(international: string): string[] {
  const m = /^55(\d{2})(9?)(\d{8})$/.exec(international);
  if (!m) return [international];
  const [, ddd, nine, rest] = m;
  const with9 = `55${ddd}9${rest}`;
  const without9 = `55${ddd}${rest}`;
  return nine ? [with9, without9] : [without9, with9];
}

/** Chave para comparar números com ou sem o nono dígito: país + DDD + 8 últimos dígitos. */
export function phoneKey(digits: string): string {
  const d = digits.replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) return `55${d.slice(2, 4)}${d.slice(-8)}`;
  return d;
}

/** Parte do telefone de um endereço do WhatsApp ("5532999582048@s.whatsapp.net" → "5532999582048"). */
export function jidPhone(jid: string | null | undefined): string | null {
  if (!jid || !jid.endsWith('@s.whatsapp.net')) return null;
  return jid.split('@')[0].split(':')[0];
}

/** (32) 99958-2048 */
export function formatPhoneBR(phone: string): string {
  const d = phone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return phone;
}

const WEEKDAY = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export interface When {
  /** "hoje", "amanhã" ou "quinta-feira, 05/12" */
  day: string;
  /** "05/12" */
  date: string;
  /** "14:30" */
  time: string;
}

export function describeWhen(startsAt: Date, timeZone: string, now = new Date()): When {
  const p = zonedParts(startsAt, timeZone);
  const today = zonedParts(now, timeZone).ymd;
  const [, mm, dd] = p.ymd.split('-');
  const date = `${dd}/${mm}`;
  const time = `${String(Math.floor(p.minuteOfDay / 60)).padStart(2, '0')}:${String(p.minuteOfDay % 60).padStart(2, '0')}`;
  let day = `${WEEKDAY[p.weekday]}, ${date}`;
  if (p.ymd === today) day = 'hoje';
  else if (p.ymd === addDaysYmd(today, 1)) day = `amanhã (${WEEKDAY[p.weekday]}, ${date})`;
  return { day, date, time };
}

export interface MessageContext {
  patientName: string;
  clinicName: string;
  professionalName?: string;
  /** WhatsApp para falar com uma pessoa (o desta conversa é automático). */
  contactPhone?: string | null;
  when?: When;
  meetingUrl?: string | null;
  /** O paciente ainda não confirmou: o lembrete pede a resposta (1/2/3 no de 24h; 1/2 no de 2h). */
  askConfirmation?: boolean;
  /** Quantas sessões seguintes da mesma repetição (mensagem de agendamento). */
  moreInSeries?: number;
  /** Cobrança: link da página e valores em centavos. */
  paymentUrl?: string;
  pixCents?: number;
  cardCents?: number;
  /** Mensalidade: nome do mês e os dias das sessões cobradas (dd/mm). */
  month?: string;
  sessionDates?: string[];
  /** Pacote: quantas sessões. */
  packageSessions?: number;
  /** Formulário: nome e link. */
  formTitle?: string;
  formUrl?: string;
  /** Link pessoal do paciente. */
  portalUrl?: string;
  /** Aviso ao profissional: celular do paciente e a situação (aprovação ou pagamento). */
  patientPhone?: string | null;
  situation?: string;
  /** Link da página de autoagendamento. */
  bookingUrl?: string;
}

/** "03/12, 10/12 e 17/12" */
export function joinDates(dates: string[]): string {
  return dates.length <= 1 ? (dates[0] ?? '') : `${dates.slice(0, -1).join(', ')} e ${dates[dates.length - 1]}`;
}

const OPTIONS_24H = 'Responda com o número:\n*1* - Confirmar presença\n*2* - Cancelar\n*3* - Remarcar';
const OPTIONS_2H = 'Responda *1* para confirmar ou *2* se não puder vir.';

const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

/** Valores dos campos {…} dos modelos de mensagem (ver wa-templates.ts). Blocos que não se aplicam ficam vazios. */
export function templateValues(ctx: MessageContext, options: 'full' | 'short' = 'full'): Partial<Record<Placeholder, string>> {
  const phone = ctx.contactPhone ? formatPhoneBR(ctx.contactPhone) : '';
  const values: Partial<Record<Placeholder, string>> = {
    nome: ctx.patientName.trim().split(/\s+/)[0],
    clinica: ctx.clinicName,
    profissional: ctx.professionalName ?? '',
    dia: ctx.when?.day ?? '',
    data: ctx.when?.date ?? '',
    hora: ctx.when?.time ?? '',
    link_sala: ctx.meetingUrl ? `Sessão online. Link da sala:\n${ctx.meetingUrl}` : '',
    link_meet: ctx.meetingUrl ?? '',
    opcoes: ctx.askConfirmation ? (options === 'full' ? OPTIONS_24H : OPTIONS_2H) : '',
    proximas_sessoes: ctx.moreInSeries ? `Também ficaram marcadas as próximas ${ctx.moreInSeries} sessões, no mesmo horário.` : '',
    contato: phone ? `Para falar com a clínica: ${phone}` : '',
    telefone_clinica: phone,
  };
  if (ctx.paymentUrl) {
    values.link_pagamento = ctx.paymentUrl;
    values.valores =
      ctx.pixCents === ctx.cardCents ? `Valor: ${money(ctx.pixCents ?? 0)} (PIX ou cartão)` : `PIX: ${money(ctx.pixCents ?? 0)}\nCartão: ${money(ctx.cardCents ?? 0)}`;
  }
  if (ctx.month) values.mes = ctx.month;
  if (ctx.sessionDates?.length) {
    const n = ctx.sessionDates.length;
    values.sessoes = `${n} ${n === 1 ? 'sessão' : 'sessões'}: ${joinDates(ctx.sessionDates)}`;
  }
  if (ctx.packageSessions) values.quantidade = String(ctx.packageSessions);
  if (ctx.formUrl) {
    values.formulario = ctx.formTitle ?? '';
    values.link_formulario = ctx.formUrl;
  }
  if (ctx.portalUrl) values.link_paciente = ctx.portalUrl;
  values.paciente = ctx.patientName.trim();
  values.celular_paciente = ctx.patientPhone ? formatPhoneBR(ctx.patientPhone) : '';
  values.situacao = ctx.situation ?? '';
  if (ctx.bookingUrl) values.link_agendamento = ctx.bookingUrl;
  return values;
}
