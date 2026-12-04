import { addDaysYmd, zonedParts } from '../common/timezone';
export { toInternationalBR } from '../reminders/whatsapp.sender';

/**
 * Textos das mensagens do WhatsApp e leitura das respostas do paciente.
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
  /** O paciente ainda não confirmou: o lembrete pede a resposta 1/2/3. */
  askConfirmation?: boolean;
  /** Quantas sessões seguintes da mesma repetição (mensagem de agendamento). */
  moreInSeries?: number;
  /** Cancelamento desta e das próximas sessões da repetição. */
  wholeSeries?: boolean;
  /** Escolha de variação do texto (0, 1, 2...): mensagens idênticas em série chamam atenção do WhatsApp. */
  variant?: number;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0];
const pick = <T>(options: T[], variant = 0): T => options[Math.abs(variant) % options.length];

function greeting(ctx: MessageContext): string {
  return `${pick(['Olá', 'Oi', 'Olá'], ctx.variant)}, ${firstName(ctx.patientName)}!`;
}

function footer(ctx: MessageContext): string {
  const contact = ctx.contactPhone ? `\nPara falar com a clínica: ${formatPhoneBR(ctx.contactPhone)}` : '';
  return `\n\n_Mensagem automática · ${ctx.clinicName}_${contact}`;
}

const withProfessional = (ctx: MessageContext) => (ctx.professionalName ? ` com ${ctx.professionalName}` : '');
const meeting = (ctx: MessageContext) => (ctx.meetingUrl ? `\n\nSessão online. Link da sala:\n${ctx.meetingUrl}` : '');

const OPTIONS = '\n\nResponda com o número:\n*1* - Confirmar presença\n*2* - Cancelar\n*3* - Remarcar';

export function bookedText(ctx: MessageContext): string {
  const w = ctx.when!;
  const series = ctx.moreInSeries ? `\nTambém ficaram marcadas as próximas ${ctx.moreInSeries} sessões, no mesmo horário.` : '';
  return `${greeting(ctx)} Sua sessão${withProfessional(ctx)} está marcada para *${w.day} às ${w.time}*.${series}${meeting(ctx)}${footer(ctx)}`;
}

export function reminder24hText(ctx: MessageContext): string {
  const w = ctx.when!;
  const lead = pick(['Passando para lembrar da sua sessão', 'Lembrete da sua sessão', 'Só para lembrar: você tem sessão'], ctx.variant);
  return `${greeting(ctx)} ${lead}${withProfessional(ctx)} *${w.day} às ${w.time}*.${meeting(ctx)}${ctx.askConfirmation ? OPTIONS : ''}${footer(ctx)}`;
}

export function reminder2hText(ctx: MessageContext): string {
  const w = ctx.when!;
  const ask = ctx.askConfirmation ? '\n\nResponda *1* para confirmar ou *2* se não puder vir.' : '';
  return `${greeting(ctx)} Sua sessão${withProfessional(ctx)} começa *${w.day === 'hoje' ? 'hoje' : w.day} às ${w.time}*.${meeting(ctx)}${ask}${footer(ctx)}`;
}

export function canceledText(ctx: MessageContext): string {
  const w = ctx.when!;
  const which = ctx.wholeSeries
    ? `A sessão de ${w.day} às ${w.time} e as seguintes desta repetição foram canceladas`
    : `A sessão de ${w.day} às ${w.time} foi cancelada`;
  return `${greeting(ctx)} ${which}${ctx.professionalName ? ` (${ctx.professionalName})` : ''}.\nPara marcar outro horário, fale com a clínica.${footer(ctx)}`;
}

export function rescheduledText(ctx: MessageContext): string {
  const w = ctx.when!;
  return `${greeting(ctx)} Sua sessão${withProfessional(ctx)} mudou de horário. Novo horário: *${w.day} às ${w.time}*.${meeting(ctx)}${footer(ctx)}`;
}

export function birthdayText(ctx: MessageContext): string {
  const name = firstName(ctx.patientName);
  const text = pick(
    [
      `Feliz aniversário, ${name}! 🎉 Toda a equipe da ${ctx.clinicName} deseja um novo ano com muita saúde, leveza e boas conquistas.`,
      `Parabéns pelo seu dia, ${name}! 🎂 A equipe da ${ctx.clinicName} deseja um ano cheio de coisas boas para você.`,
      `${name}, hoje o dia é seu! 🎉 Parabéns! Desejamos muita saúde e alegria neste novo ciclo. Um abraço da equipe da ${ctx.clinicName}.`,
    ],
    ctx.variant,
  );
  return `${text}\n\n_Mensagem automática · ${ctx.clinicName}_`;
}

/** Respostas automáticas às escolhas 1, 2 e 3. */
export function replyAckText(choice: ReplyChoice, ctx: MessageContext): string {
  const w = ctx.when!;
  const contact = ctx.contactPhone ? ` Se preferir, chame a clínica: ${formatPhoneBR(ctx.contactPhone)}.` : '';
  if (choice === 1) return `Presença confirmada! ✅ Até ${w.day} às ${w.time}.`;
  if (choice === 2) return `Tudo bem, a sessão de ${w.day} às ${w.time} foi cancelada.${contact || ' Para marcar outro horário, fale com a clínica.'}`;
  return `Certo! Avisamos a clínica que você quer remarcar a sessão de ${w.day} às ${w.time}. Ela continua marcada até a clínica combinar o novo horário com você.${contact}`;
}

/** Quem escreve algo que não é 1, 2 ou 3 recebe (no máximo uma vez por dia) o aviso de que a conversa é automática. */
export function automatedNoticeText(clinicName: string, contactPhone?: string | null): string {
  const contact = contactPhone
    ? ` Para falar com uma pessoa da ${clinicName}, chame ${formatPhoneBR(contactPhone)}.`
    : ' Para falar com uma pessoa, entre em contato com a clínica.';
  return `Esta conversa é automática e serve só para confirmar sessões (responda 1, 2 ou 3 ao lembrete).${contact}`;
}
