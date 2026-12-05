export type Role = 'ADMIN' | 'PROFESSIONAL' | 'RECEPTIONIST';

export type AppointmentStatus = 'PENDING' | 'SCHEDULED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELED' | 'NO_SHOW';

export interface Me {
  id: string;
  name: string;
  email: string;
  role: Role;
  specialty: string | null;
  color: string;
  clinic: { id: string; name: string };
  /** Aparência escolhida em Configurações > Minha conta. */
  theme?: 'BLUE' | 'SAGE';
  /** Aprova os agendamentos feitos pelo site antes de confirmar. */
  bookingNeedsApproval?: boolean;
  /** WhatsApp em que recebe os avisos (novo agendamento pelo site). */
  whatsappPhone?: string | null;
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
  /** Valor da sessão deste paciente (preenche o agendamento). */
  sessionPriceCents: number | null;
  billingMode: BillingMode;
  /** Dia da mensalidade (1 a 28). */
  billingDay: number | null;
  createdAt: string;
}

/** Como o paciente paga: cada sessão, mensalidade (soma das sessões do mês) ou pacote pago antes. */
export type BillingMode = 'PER_SESSION' | 'MONTHLY' | 'PACKAGE';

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
  patient: { id: string; name: string; phone: string | null; billingMode: BillingMode };
  professional: { id: string; name: string; color: string };
  /** Recebimento ativo ligado ao atendimento: com algum item, está pago. */
  financialEntries: { id: string }[];
  /** Sessão coberta por um pacote (pago ou ainda não). */
  package: { id: string; sessions: number; paidAt: string | null } | null;
  /** Mensalidade em aberto que inclui esta sessão. */
  paymentItems: { payment: { period: string | null } }[];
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
export type RecordKind = 'ANAMNESIS' | 'EVOLUTION' | 'REFERRAL' | 'DOCUMENT' | 'NOTE' | 'ASSESSMENT';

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
  professionals: { id: string; name: string; specialty: string | null; durations: DurationOption[]; needsApproval: boolean }[];
}

/** Duração que o paciente pode escolher no agendamento online e o valor dela. */
export interface DurationOption {
  minutes: 30 | 60;
  priceCents: number;
}

/** Configurações → Agendamento online: valores (30 min e 1 hora) e WhatsApp de cada profissional. */
export interface BookingOptions {
  id: string;
  name: string;
  price30Cents: number | null;
  price60Cents: number | null;
  whatsappPhone: string | null;
  /** Aprova os pedidos do site antes de confirmar. */
  needsApproval: boolean;
}

/** Resposta do agendamento pela página pública. */
export interface BookingConfirmation {
  startsAt: string;
  professionalName: string;
  endsAt: string;
  priceCents: number | null;
  /** Token da página /pagar quando o paciente escolheu pagar agora. */
  paymentToken: string | null;
  /** O profissional aprova antes: o horário fica reservado até a resposta. */
  pendingApproval: boolean;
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

export type ChargeKind = 'SESSION' | 'MONTHLY' | 'PACKAGE';

/** Cobrança da mensalidade ou do pacote. */
export interface Charge {
  id: string;
  kind: ChargeKind;
  title: string | null;
  status: 'PENDING' | 'PAID' | 'CANCELED' | 'EXPIRED';
  baseCents: number;
  pixCents: number;
  cardCents: number;
  url: string;
  sessions: number;
  createdAt: string;
  paidAt: string | null;
  patient: { id: string; name: string } | null;
  whatsapp?: { sent: boolean; reason?: string };
}

export interface SessionPackage {
  id: string;
  sessions: number;
  priceCents: number;
  autoRenew: boolean;
  paidAt: string | null;
  canceledAt: string | null;
  renewedAt: string | null;
  createdAt: string;
  professional: { id: string; name: string };
  /** Sessões ligadas ao pacote (marcadas, realizadas ou faltas). */
  scheduled: number;
  /** Dessas, as que já aconteceram. */
  used: number;
  charge: Charge | null;
}

export interface PatientBilling {
  sessionPriceCents: number | null;
  billingMode: BillingMode;
  billingDay: number | null;
  paymentsEnabled: boolean;
  nextMonthly: { date: string; sessions: number; totalCents: number } | null;
  packages: SessionPackage[];
  charges: Charge[];
}

export interface PublicPayment {
  clinicName: string;
  professionalName: string;
  patientFirstName: string;
  kind: ChargeKind;
  /** "Mensalidade de dezembro de 2026", "Pacote de 4 sessões" (null na cobrança de uma sessão). */
  title: string | null;
  startsAt: string | null;
  /** Mensalidade: horários das sessões cobradas. */
  sessions: string[];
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

/** Formulários que o paciente responde pelo link (Fase 3). */
export type FormKind = 'ANAMNESIS' | 'PHQ9' | 'GAD7';

export interface FormResult {
  score: number | null;
  maxScore: number | null;
  severity: string | null;
  /** PHQ-9: marcou pensamentos de se ferir ou de morte (item 9). */
  risk: boolean;
}

export interface FormRequest {
  id: string;
  kind: FormKind;
  title: string;
  status: 'PENDING' | 'ANSWERED' | 'CANCELED' | 'EXPIRED';
  createdAt: string;
  answeredAt: string | null;
  expiresAt: string;
  /** Link para o paciente (só enquanto aguarda resposta). */
  url: string | null;
  result: FormResult | null;
  whatsapp?: { sent: boolean; reason?: string };
}

export interface FormQuestion {
  id: string;
  text: string;
  type: 'scale' | 'choice' | 'text';
  options?: { value: number; label: string }[];
  required: boolean;
  hint?: string;
}

export interface PublicForm {
  clinicName: string;
  professionalName: string;
  patientFirstName: string;
  kind: FormKind;
  title: string;
  intro: string;
  questions: FormQuestion[];
  status: 'PENDING' | 'ANSWERED' | 'EXPIRED';
}

/** Bloqueio de agenda (férias, feriado...). professional null: a clínica toda. */
export interface ScheduleBlock {
  id: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  professional: { id: string; name: string } | null;
  /** Sessões que já estavam marcadas no período. */
  affected: { id: string; startsAt: string; patientName: string; professionalName: string }[];
}

export interface WaitlistEntry {
  id: string;
  patient: { id: string; name: string; phone: string | null; whatsappOptIn: boolean };
  professional: { id: string; name: string };
  notes: string | null;
  createdAt: string;
  lastOfferAt: string | null;
}

/** Aprovar/recusar pedido do site: a sessão e se o paciente foi avisado. */
export interface DecisionResult {
  appointment: Appointment;
  whatsapp: { sent: boolean; reason?: string };
}

export type PortalPaymentState = 'PAID' | 'PACKAGE' | 'MONTHLY' | 'DUE' | 'NONE';

/** Página do link pessoal do paciente. */
export interface PortalView {
  clinicName: string;
  timezone: string;
  patientFirstName: string;
  changeDeadlineHours: number;
  sessions: {
    id: string;
    startsAt: string;
    endsAt: string;
    status: AppointmentStatus;
    professionalName: string;
    professionalWhatsapp: string | null;
    videoCall: boolean;
    meetingUrl: string | null;
    canChange: boolean;
    payment: PortalPaymentState;
    priceCents: number | null;
  }[];
  charges: { title: string; baseCents: number; url: string }[];
  forms: { title: string; url: string }[];
  offers: { id: string; startsAt: string; endsAt: string; professionalName: string }[];
}

/** Painel → "Acontecendo agora". */
export type ActivityItem =
  | { kind: 'FORM_ANSWERED'; at: string; patientId: string; patientName: string; title: string }
  | { kind: 'PAYMENT_PAID'; at: string; patientId: string | null; patientName: string | null; cents: number; method: PaymentMethod | null }
  | { kind: 'BIRTHDAY'; at: string; patientId: string; patientName: string; when: 'TODAY' | 'TOMORROW' };

/** Painel → recebido nos últimos 6 meses e o que falta receber no mês (administrador e recepção). */
export interface DashboardFinance {
  months: { month: string; incomeCents: number }[];
  receivedCents: number;
  toReceiveCents: number;
}

/** GET /public/billing/pricing: o que a página de apresentação mostra dos planos. */
export interface PublicPricing {
  trialDays: number;
  /** Taxas somadas ao valor quando a plataforma repassa a taxa do Mercado Pago; null = sem repasse. */
  fees: { pixFeeBps: number; cardFeeBps: number } | null;
  free: { maxPatients: number; dailyPaymentLinks: number; dailyMeetings: number };
  professional: { monthlyCents: number; annualCents: number; maxProfessionals: number; maxReceptionists: number };
  clinic: { monthlyCents: number; annualCents: number; maxProfessionals: number };
}
