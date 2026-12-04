import type { AppointmentStatus, PaymentMethod, Role } from '@/types';

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Administrador',
  PROFESSIONAL: 'Profissional',
  RECEPTIONIST: 'Recepção',
};

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  SCHEDULED: 'Agendado',
  CONFIRMED: 'Confirmado',
  COMPLETED: 'Atendido',
  CANCELED: 'Cancelado',
  NO_SHOW: 'Faltou',
};

/** Resposta do paciente ao lembrete automático do WhatsApp. */
export const PATIENT_REPLY_LABEL = {
  CONFIRMED: 'Confirmou pelo WhatsApp',
  CANCELED: 'Cancelou pelo WhatsApp',
  RESCHEDULE: 'Pediu para remarcar',
} as const;

export const STATUS_STYLE: Record<AppointmentStatus, string> = {
  SCHEDULED: 'bg-slate-100 text-slate-700',
  CONFIRMED: 'bg-sky-100 text-sky-700',
  COMPLETED: 'bg-emerald-100 text-emerald-700',
  CANCELED: 'bg-rose-100 text-rose-700',
  NO_SHOW: 'bg-amber-100 text-amber-800',
};

export function formatCpf(cpf: string | null): string {
  if (!cpf) return '—';
  return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}

export function formatPhone(phone: string | null): string {
  if (!phone) return '—';
  const d = phone.replace(/\D/g, '');
  if (d.length === 11) return d.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');
  if (d.length === 10) return d.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3');
  return phone;
}

/** Datas "somente dia" vêm do backend como 1990-05-20T00:00:00.000Z; exibimos sem fuso. */
export function formatDateOnly(iso: string | null): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

// ---------- dinheiro ----------

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** 15000 → "R$ 150,00" */
export function formatMoney(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—';
  return BRL.format(cents / 100);
}

/** Maior valor aceito pela API (R$ 1.000.000,00), em centavos. */
export const MAX_MONEY_CENTS = 100_000_000;
export const MAX_MONEY_MESSAGE = 'O valor máximo é R$ 1.000.000,00';

/** "150", "150,5", "1.234,56" ou "R$ 150,00" → centavos. Texto vazio → null. Inválido → NaN. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[R$\s]/g, '');
  if (clean === '') return null;
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(clean)) return Number.NaN;
  const [int, dec = ''] = clean.replace(/\./g, '').split(',');
  return Number(int) * 100 + Number(dec.padEnd(2, '0'));
}

/** Centavos → texto para editar num campo ("150,00"). */
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CREDIT_CARD: 'Cartão de crédito',
  DEBIT_CARD: 'Cartão de débito',
  BANK_TRANSFER: 'Transferência',
  HEALTH_INSURANCE: 'Convênio',
  OTHER: 'Outro',
};

// ---------- horários ----------

/** 510 → "08:30" */
export function minutesToTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** "08:30" → 510 */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export const WEEKDAY_LABEL = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

// ---------- WhatsApp ----------

/** Link "clique para conversar" do WhatsApp com a mensagem já escrita (gratuito, envio manual). */
export function whatsappLink(phone: string, text: string): string | null {
  const international = toWhatsAppNumber(phone);
  return international ? `https://wa.me/${international}?text=${encodeURIComponent(text)}` : null;
}

/**
 * Links para abrir a conversa já com a mensagem escrita:
 * - app: no computador, abre direto o aplicativo do WhatsApp instalado (whatsapp://);
 *        no celular, usa o wa.me, que o próprio celular abre no aplicativo.
 * - web: alternativa pelo WhatsApp Web, para quem não tem o aplicativo no computador.
 */
export function whatsappLinks(phone: string, text: string, userAgent = navigator.userAgent): { app: string; web: string } | null {
  const international = toWhatsAppNumber(phone);
  if (!international) return null;
  const encoded = encodeURIComponent(text);
  const isMobile = /Android|iPhone|iPad|iPod/i.test(userAgent);
  return {
    app: isMobile ? `https://wa.me/${international}?text=${encoded}` : `whatsapp://send?phone=${international}&text=${encoded}`,
    web: `https://web.whatsapp.com/send?phone=${international}&text=${encoded}`,
  };
}

/** Telefone brasileiro → formato internacional sem símbolos (55 + DDD + número). Inválido → null. */
export function toWhatsAppNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  return /^55\d{10,11}$/.test(digits) ? digits : /^\d{10,11}$/.test(digits) ? `55${digits}` : null;
}

/** "TCC, Ansiedade; Casais" → ["TCC", "Ansiedade", "Casais"] (sem vazios nem repetidas). */
export function parseSpecialties(text: string): string[] {
  return [...new Set(text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean))];
}

/** Valida a lista digitada de especialidades; devolve a mensagem de erro ou null. */
export function specialtiesError(text: string): string | null {
  const list = parseSpecialties(text);
  if (list.length > 10) return 'Informe no máximo 10 especialidades';
  if (list.some((s) => s.length > 60)) return 'Cada especialidade pode ter até 60 caracteres';
  return null;
}
