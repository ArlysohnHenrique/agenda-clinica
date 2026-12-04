export type Role = 'ADMIN' | 'PROFESSIONAL' | 'RECEPTIONIST';

export type AppointmentStatus = 'SCHEDULED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELED' | 'NO_SHOW';

export interface Me {
  id: string;
  name: string;
  email: string;
  role: Role;
  specialty: string | null;
  color: string;
  clinic: { id: string; name: string };
  /** Aparência escolhida em Minha conta. */
  theme?: 'CLASSIC' | 'SERENE';
  /** Mostra o atalho do painel da plataforma (o acesso é conferido no servidor). */
  platformAdmin?: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: Role;
  specialty: string | null;
  specialties: string[];
  color: string;
  active: boolean;
  createdAt: string;
}

export interface Patient {
  id: string;
  name: string;
  cpf: string | null;
  birthDate: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  consentAt: string | null;
  whatsappOptIn: boolean;
  waPrefs: WaPrefs | null;
  anonymizedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Appointment {
  id: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  /** ONLINE = marcado pelo paciente na página pública (não tem relação com videochamada). */
  source: 'STAFF' | 'ONLINE';
  /** Atendimento por videochamada. */
  videoCall: boolean;
  /** Marcado com "Repetir": atendimentos da mesma série compartilham este id. */
  seriesId: string | null;
  /** Sala do Google Meet exclusiva deste atendimento (criada sob demanda). */
  meetingUrl: string | null;
  priceCents: number | null;
  /** Forma de pagamento combinada no agendamento. */
  paymentMethod: PaymentMethod | null;
  notes: string | null;
  reminderSentAt: string | null;
  /** Resposta do paciente ao lembrete do WhatsApp. */
  patientReply: 'CONFIRMED' | 'CANCELED' | 'RESCHEDULE' | null;
  patientRepliedAt: string | null;
  patient: { id: string; name: string; phone: string | null };
  professional: { id: string; name: string; color: string };
  /** Recebimento ativo ligado ao atendimento: com algum item, está pago. */
  financialEntries: { id: string }[];
}

/** Situação da conexão do usuário logado com o Google. */
export interface GoogleStatus {
  /** A clínica configurou as credenciais do Google no servidor. */
  configured: boolean;
  connected: boolean;
  email: string | null;
}

export type PaymentMethod = 'PIX' | 'CASH' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'BANK_TRANSFER' | 'HEALTH_INSURANCE' | 'OTHER';
export type EntryType = 'INCOME' | 'EXPENSE';

export interface FinancialEntry {
  id: string;
  type: EntryType;
  amountCents: number;
  method: PaymentMethod;
  category: string;
  description: string | null;
  date: string;
  canceledAt: string | null;
  createdAt: string;
  patient: { id: string; name: string } | null;
  professional: { id: string; name: string } | null;
  appointment: { id: string; startsAt: string } | null;
  createdBy: { id: string; name: string };
}

export interface Receipt {
  entry: FinancialEntry;
  clinicName: string;
  patientCpf: string | null;
}

export interface MonthlySummary {
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
  incomeByMethod: { method: PaymentMethod; cents: number }[];
  incomeByProfessional: { id: string | null; name: string; cents: number }[];
  expenseByCategory: { category: string; cents: number }[];
  daily: { date: string; incomeCents: number; expenseCents: number }[];
  appointments: { total: number; completed: number; canceled: number; noShow: number; attendanceRate: number | null };
}

/** Tipo do registro no prontuário (registro documental, Resolução CFP nº 01/2009). */
export type RecordKind = 'ANAMNESIS' | 'EVOLUTION' | 'REFERRAL' | 'DOCUMENT' | 'NOTE';

export interface ClinicalRecord {
  id: string;
  kind: RecordKind;
  content: string;
  createdAt: string;
  appointment: { id: string; startsAt: string } | null;
}

export interface ClinicSettings {
  id: string;
  name: string;
  timezone: string;
  slug: string | null;
  onlineBookingEnabled: boolean;
  remindersEnabled: boolean;
  whatsappConfigured: boolean;
  /** baileys: WhatsApp próprio da plataforma (várias mensagens e respostas 1/2/3); meta: só um lembrete. */
  whatsappMode: 'none' | 'meta' | 'baileys';
  waBooked: boolean;
  waReminder24h: boolean;
  waReminder2h: boolean;
  waCanceled: boolean;
  waBirthday: boolean;
}

export type WaPrefKey = 'booked' | 'reminder24h' | 'reminder2h' | 'canceled' | 'birthday';
/** Exceções do paciente às mensagens da clínica (sem a chave = segue a clínica). */
export type WaPrefs = Partial<Record<WaPrefKey, boolean>>;

export interface AvailabilityItem {
  weekday: number;
  startMinute: number;
  endMinute: number;
  slotMinutes: number;
}

export interface PublicClinic {
  name: string;
  timezone: string;
  /** A clínica recebe pagamentos online (Mercado Pago conectado). */
  acceptsPayments: boolean;
  professionals: { id: string; name: string; specialty: string | null; durations: DurationOption[] }[];
}

/** Duração que o paciente pode escolher no agendamento online e o valor dela. */
export interface DurationOption {
  minutes: 30 | 60;
  priceCents: number;
}

/** Clínica → agendamento online: valores (30 min e 1 hora) e WhatsApp de cada profissional. */
export interface BookingOptions {
  id: string;
  name: string;
  price30Cents: number | null;
  price60Cents: number | null;
  whatsappPhone: string | null;
}

/** Resposta do agendamento pela página pública. */
export interface BookingConfirmation {
  startsAt: string;
  professionalName: string;
  endsAt: string;
  priceCents: number | null;
  /** Token da página /pagar quando o paciente escolheu pagar agora. */
  paymentToken: string | null;
  professionalWhatsapp: string | null;
}

/** Dados profissionais impressos nos documentos (declaração, atestado, relatório, laudo, parecer, recibo). */
export interface ProfessionalProfile {
  id: string;
  name: string;
  docName: string | null;
  specialty: string | null;
  /** Especialidades e áreas de atuação, impressas nos documentos. */
  specialties: string[];
  councilType: string | null;
  councilNumber: string | null;
  councilState: string | null;
  rqe: string | null;
  docPhone: string | null;
  docAddress: string | null;
  docCity: string | null;
  /** Data URL da imagem, pronta para <img src>. */
  logo: string | null;
  signature: string | null;
}

/** Cobrança por link (Mercado Pago). O Access Token nunca volta do servidor. */
export interface PaymentSettings {
  configured: boolean;
  /** O servidor tem a aplicação do sistema: mostra o botão "Conectar com Mercado Pago". */
  oauthAvailable: boolean;
  /** Conectada pelo botão (renovação automática) ou colando o Access Token. */
  connectedVia: 'oauth' | 'manual' | null;
  accountName: string | null;
  /** Credencial de teste (TEST-...): pagamentos de mentira, para experimentar. */
  testMode: boolean;
  webhookSecretSet: boolean;
  /** Repassa a taxa ao paciente (o valor do PIX e do cartão fica um pouco maior). */
  passFees: boolean;
  pixFeePercent: number;
  cardFeePercent: number;
}

export interface PaymentLink {
  url: string;
  baseCents: number;
  pixCents: number;
  cardCents: number;
  /** Só quando pediu o envio automático: se saiu pelo WhatsApp do sistema (senão, o motivo). */
  whatsapp?: { sent: boolean; reason?: string };
}

export interface PublicPayment {
  clinicName: string;
  professionalName: string;
  patientFirstName: string;
  startsAt: string;
  timezone: string;
  status: 'PENDING' | 'PAID' | 'CANCELED' | 'EXPIRED';
  pixCents: number;
  cardCents: number;
  passFees: boolean;
}

/** Números da tela Início num período (ou desde sempre). */
export interface AppointmentsSummary {
  appointments: number;
  confirmed: number;
  completed: number;
  canceled: number;
  rescheduled: number;
  patients: number;
}
