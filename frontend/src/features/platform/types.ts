export type Plan = 'FREE' | 'PROFESSIONAL' | 'CLINIC';
export type BillingCycle = 'MONTHLY' | 'ANNUAL';

export const PLAN_LABEL: Record<Plan, string> = { FREE: 'Gratuito', PROFESSIONAL: 'Profissional', CLINIC: 'Clínica' };
export const PLAN_STYLE: Record<Plan, string> = {
  FREE: 'bg-slate-100 text-slate-700',
  PROFESSIONAL: 'bg-brand-50 text-brand-700',
  CLINIC: 'bg-indigo-50 text-indigo-700',
};
export const CYCLE_LABEL: Record<BillingCycle, string> = { MONTHLY: 'Mensal', ANNUAL: 'Anual' };

export interface PlatformStatus {
  name: string;
  email: string;
  totpEnabled: boolean;
  unlockedUntil: string | null;
}

export interface Overview {
  clinics: number;
  clinicsLast30: number;
  activeClinicsLast30: number;
  users: number;
  professionals: number;
  patients: number;
  appointments: number;
  appointmentsLast30: number;
  onlineBookingsLast30: number;
  plans: { plan: Plan; clinics: number }[];
  plansExpiringIn7Days: number;
  payments: { last30: { count: number; cents: number }; total: { count: number; cents: number } };
  integrations: { mercadoPago: number; google: number; onlineBooking: number; reminders: number };
  signupsByMonth: { month: string; clinics: number }[];
  subscriptions: { active: number; last30: { count: number; cents: number }; total: { count: number; cents: number } };
  hiddenClinics: { demo: number; test: number };
}

export interface ClinicRow {
  id: string;
  name: string;
  slug: string | null;
  createdAt: string;
  plan: Plan;
  planCycle: BillingCycle | null;
  planExpiresAt: string | null;
  planExpired: boolean;
  isTest: boolean;
  onTrial: boolean;
  owner: { name: string; email: string } | null;
  demo: boolean;
  users: number;
  patients: number;
  appointments: number;
  appointmentsLast30: number;
  lastLoginAt: string | null;
}

export interface ClinicDetail {
  id: string;
  name: string;
  slug: string | null;
  timezone: string;
  createdAt: string;
  plan: Plan;
  planCycle: BillingCycle | null;
  planExpiresAt: string | null;
  planUpdatedAt: string | null;
  isTest: boolean;
  onlineBookingEnabled: boolean;
  remindersEnabled: boolean;
  mpAccountName: string | null;
  mercadoPagoConnected: boolean;
  demo: boolean;
  users: {
    id: string;
    name: string;
    email: string;
    role: 'ADMIN' | 'PROFESSIONAL' | 'RECEPTIONIST';
    active: boolean;
    createdAt: string;
    emailVerifiedAt: string | null;
    googleConnectedAt: string | null;
    locked: boolean;
    lastLoginAt: string | null;
  }[];
  counts: {
    patients: number;
    patientsWithoutConsent: number;
    patientsAnonymized: number;
    appointments: number;
    appointmentsLast30: number;
    records: number;
    financialEntries: number;
    paymentsPaid: number;
    paymentsPaidCents: number;
  };
}

export type SettingGroup = 'google' | 'mercadopago' | 'email' | 'whatsapp' | 'system';

export interface SettingView {
  key: string;
  group: SettingGroup;
  label: string;
  help?: string;
  secret?: boolean;
  options?: string[];
  source: 'panel' | 'railway' | 'none';
  display: string | null;
  updatedAt: string | null;
}

export interface SettingsResponse {
  editable: SettingView[];
  locked: { key: string; label: string; configured: boolean }[];
}

export interface Governance {
  security: {
    failedLogins24h: number;
    failedLogins7d: number;
    lockedAccounts: number;
    sessionTheftSuspected30d: number;
    unverifiedAccounts: number;
    activeSessions: number;
  };
  lgpd: {
    patients: number;
    patientsWithoutConsent: number;
    patientsAnonymized: number;
    exportsLast30: number;
    exportsTotal: number;
    anonymizationsLast30: number;
    encryptedRecords: number;
    auditRetentionDays: number;
    auditEntries: number;
    oldestAuditAt: string | null;
  };
  admins: {
    email: string;
    userId: string | null;
    name: string | null;
    hasAccount: boolean;
    active: boolean;
    totpEnabled: boolean;
    lastAccessAt: string | null;
  }[];
}

export interface PlatformAuditEntry {
  id: string;
  email: string;
  action: string;
  target: string | null;
  detail: string | null;
  ip: string | null;
  createdAt: string;
}

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  ENABLE_2FA: 'Ativou a verificação em duas etapas',
  ENABLE_2FA_FAILED: 'Errou o código ao ativar o 2FA',
  UNLOCK: 'Entrou no painel',
  UNLOCK_FAILED: 'Errou o código de acesso',
  LOCK: 'Bloqueou o painel',
  RESET_2FA: 'Redefiniu o 2FA de outro administrador',
  VIEW_CLINIC: 'Abriu os detalhes de uma clínica',
  CHANGE_PLAN: 'Mudou o plano',
  UPDATE_SETTINGS: 'Mudou configurações',
  CHANGE_PRICING: 'Mudou preços ou taxas',
  MARK_TEST: 'Marcou cadastro como teste',
  UNMARK_TEST: 'Desmarcou cadastro de teste',
  SUBSCRIPTION_PAID: 'Assinatura paga (Mercado Pago)',
  SUBSCRIPTION_REFUNDED: 'Assinatura reembolsada (Mercado Pago)',
  SUBSCRIPTION_CHARGEBACK: 'Assinatura contestada no cartão',
  SUBSCRIPTION_PARTIAL_REFUND: 'Reembolso parcial de assinatura',
  SUGGESTION_UPDATED: 'Alterou uma sugestão',
  SUGGESTION_MERGED: 'Juntou sugestões repetidas',
  SUGGESTION_DELETED: 'Apagou uma sugestão',
  WHATSAPP_QUEUE_CLEANUP: 'Limpou a fila do WhatsApp',
  BACKUP_DOWNLOAD: 'Baixou o backup do banco',
  BACKUP_FAILED: 'Backup do banco não concluído',
  RAILWAY_BACKUP: 'Pediu um backup no Railway',
  KEY_REVEAL: 'Viu a chave do prontuário',
  KEY_REVEAL_FAILED: 'Errou o código ao ver a chave',
  DRIVE_CONNECT: 'Conectou o Google Drive dos backups',
  DRIVE_CONNECT_FAILED: 'Errou o código ao conectar o Drive',
  DRIVE_DISCONNECT: 'Desconectou o Google Drive dos backups',
  DRIVE_PASSWORD: 'Trocou a senha dos backups automáticos',
  DRIVE_PASSWORD_FAILED: 'Errou o código ao trocar a senha dos backups',
  DRIVE_BACKUP: 'Backup enviado ao Google Drive',
  DRIVE_BACKUP_FAILED: 'Backup no Google Drive falhou',
};

export const platformKeys = {
  status: ['platform', 'status'] as const,
  overview: ['platform', 'overview'] as const,
  clinics: (q: string, plan: string) => ['platform', 'clinics', q, plan] as const,
  clinic: (id: string) => ['platform', 'clinic', id] as const,
  settings: ['platform', 'settings'] as const,
  pricing: ['platform', 'pricing'] as const,
  governance: ['platform', 'governance'] as const,
  audit: ['platform', 'audit'] as const,
  whatsapp: ['platform', 'whatsapp'] as const,
  whatsappTemplates: ['platform', 'whatsapp', 'templates'] as const,
  whatsappMessages: (status: string, clinicId: string) => ['platform', 'whatsapp', 'messages', status, clinicId] as const,
  backups: ['platform', 'backups'] as const,
  railwayBackups: ['platform', 'backups', 'railway'] as const,
  drive: ['platform', 'backups', 'drive'] as const,
  driveFiles: ['platform', 'backups', 'drive', 'files'] as const,
};

export interface BackupsOverview {
  keyFingerprint: string;
  lastDownload: { email: string; createdAt: string; detail: string | null } | null;
  lastKeyView: { email: string; createdAt: string } | null;
  history: { id: string; email: string; action: string; detail: string | null; createdAt: string }[];
}

export type RailwayBackups =
  | { configured: false }
  | {
      configured: true;
      volume: { id: string; mountPath: string; sizeMB: number; currentSizeMB: number; service: string };
      schedules: { id: string; name: string; kind: 'DAILY' | 'WEEKLY' | 'MONTHLY'; retentionSeconds: number | null }[];
      backups: { id: string; name: string | null; createdAt: string; expiresAt: string | null; usedMB: number | null; referencedMB: number | null }[];
    };

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR');
}

export interface PriceOption {
  plan: 'PROFESSIONAL' | 'CLINIC';
  cycle: BillingCycle;
  baseCents: number;
  pixCents: number;
  cardCents: number;
}

export interface Pricing {
  proMonthlyCents: number;
  proAnnualCents: number;
  clinicMonthlyCents: number;
  clinicAnnualCents: number;
  passFees: boolean;
  pixFeeBps: number;
  cardFeeBps: number;
  freeMaxPatients: number;
  freeDailyPaymentLinks: number;
  freeDailyMeetings: number;
  proMaxProfessionals: number;
  proMaxReceptionists: number;
  clinicMaxProfessionals: number;
  trialDays: number;
  updatedAt: string;
  options: PriceOption[];
}

export interface PlanLimits {
  plan: Plan;
  maxPatients: number | null;
  maxProfessionals: number | null;
  maxReceptionists: number | null;
  dailyPaymentLinks: number | null;
  dailyMeetings: number | null;
  reminders: boolean;
}

export interface DriveStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  connectedAt: string | null;
  connectedBy: string | null;
  keep: number;
  folderName: string;
  running: boolean;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastFileName: string | null;
  lastBytes: number | null;
}

export interface DriveFile {
  id: string;
  name: string;
  size: number | null;
  createdTime: string;
}
