import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './api';
import type {
  ActivityItem,
  DashboardFinance,
  PaymentSettings,
  Appointment,
  Charge,
  PatientBilling,
  AvailabilityItem,
  ClinicalRecord,
  ClinicSettings,
  FinancialEntry,
  GoogleStatus,
  MonthlySummary,
  Paginated,
  Patient,
  ProfessionalProfile,
  TeamMember,
  FormRequest,
  ScheduleBlock,
  WaitlistEntry,
  PublicPricing,
} from '@/types';

/**
 * Telas onde as coisas mudam por fora (o paciente responde formulário, marca pelo site, paga, responde no WhatsApp;
 * outra pessoa da equipe mexe): busca novidades a cada 30 s, só com a aba aberta e visível.
 */
export const LIVE = { refetchInterval: 30_000 } as const;

export const queryKeys = {
  team: ['team'] as const,
  patients: (params: { q: string; page: number; archived: boolean }) => ['patients', params] as const,
  patientsAll: ['patients'] as const,
  appointments: (params: { from: string; to: string; professionalId?: string }) => ['appointments', params] as const,
  appointmentsAll: ['appointments'] as const,
  patient: (id: string) => ['patients', 'detail', id] as const,
  patientAppointments: (id: string) => ['appointments', 'patient', id] as const,
  records: (patientId: string) => ['records', patientId] as const,
  entries: (params: { from: string; to: string; patientId?: string }) => ['finance', 'entries', params] as const,
  summary: (month: string) => ['finance', 'summary', month] as const,
  financeAll: ['finance'] as const,
  clinic: ['clinic'] as const,
  availability: (userId: string) => ['availability', userId] as const,
  googleStatus: ['google', 'status'] as const,
  profile: (userId: string) => ['profile', userId] as const,
  paymentSettings: ['clinic', 'payments'] as const,
  bookingOptions: ['clinic', 'booking-options'] as const,
  patientBilling: (id: string) => ['patients', 'billing', id] as const,
  charges: ['finance', 'charges'] as const,
  forms: (patientId: string) => ['forms', patientId] as const,
  pendingApprovals: ['appointments', 'pending'] as const,
  scheduleBlocks: ['schedule-blocks'] as const,
  waitlist: ['waitlist'] as const,
};

/** Cobrança do paciente: valor da sessão, mensalidade e pacotes. */
export function usePatientBilling(patientId: string) {
  return useQuery({ queryKey: queryKeys.patientBilling(patientId), queryFn: () => api.get<PatientBilling>(`/patients/${patientId}/billing`), ...LIVE });
}

/** Mensalidades e pacotes cobrados nos últimos 60 dias (financeiro). */
export function useCharges(enabled = true) {
  return useQuery({ queryKey: queryKeys.charges, queryFn: () => api.get<Charge[]>('/charges'), enabled, ...LIVE });
}

/** Dados profissionais de quem assina os documentos. */
export function useProfessionalProfile(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.profile(userId ?? ''),
    queryFn: () => api.get<ProfessionalProfile>(`/users/${userId}/profile`),
    enabled: !!userId,
  });
}

export function useGoogleStatus(enabled = true) {
  return useQuery({
    queryKey: queryKeys.googleStatus,
    queryFn: () => api.get<GoogleStatus>('/google/status'),
    enabled,
  });
}

export function useTeam() {
  return useQuery({
    queryKey: queryKeys.team,
    queryFn: () => api.get<TeamMember[]>('/users'),
  });
}

export function usePatients(params: { q: string; page: number; archived: boolean }) {
  return useQuery({
    queryKey: queryKeys.patients(params),
    queryFn: () => api.get<Paginated<Patient>>('/patients', { ...params, pageSize: 20 }),
    placeholderData: keepPreviousData,
  });
}

export function useAppointments(params: { from: string; to: string; professionalId?: string }) {
  return useQuery({
    queryKey: queryKeys.appointments(params),
    queryFn: () => api.get<Appointment[]>('/appointments', params),
    placeholderData: keepPreviousData,
    ...LIVE,
  });
}

export function usePatient(id: string) {
  return useQuery({ queryKey: queryKeys.patient(id), queryFn: () => api.get<Patient>(`/patients/${id}`), ...LIVE });
}

export function usePatientAppointments(patientId: string) {
  return useQuery({
    queryKey: queryKeys.patientAppointments(patientId),
    queryFn: () => api.get<Appointment[]>(`/appointments/by-patient/${patientId}`),
    ...LIVE,
  });
}

export function usePendingApprovals(enabled = true) {
  return useQuery({
    queryKey: queryKeys.pendingApprovals,
    queryFn: () => api.get<Appointment[]>('/appointments/pending'),
    enabled,
    ...LIVE,
  });
}

export function useScheduleBlocks(from?: string) {
  return useQuery({
    queryKey: [...queryKeys.scheduleBlocks, from ?? 'now'],
    queryFn: () => api.get<ScheduleBlock[]>(`/schedule-blocks${from ? `?from=${encodeURIComponent(from)}` : ''}`),
    ...LIVE,
  });
}

export function useWaitlist(enabled = true) {
  return useQuery({ queryKey: queryKeys.waitlist, queryFn: () => api.get<WaitlistEntry[]>('/waitlist'), enabled, ...LIVE });
}

export function useForms(patientId: string) {
  return useQuery({
    queryKey: queryKeys.forms(patientId),
    queryFn: () => api.get<FormRequest[]>(`/patients/${patientId}/forms`),
    // Dados clínicos: não reaproveitar cache antigo.
    staleTime: 0,
    gcTime: 0,
    ...LIVE,
  });
}

export function useRecords(patientId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.records(patientId),
    queryFn: () => api.get<ClinicalRecord[]>(`/patients/${patientId}/records`),
    enabled,
    // Dados clínicos: não reaproveitar cache antigo.
    staleTime: 0,
    gcTime: 0,
    ...LIVE,
  });
}

export function useEntries(params: { from: string; to: string; patientId?: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.entries(params),
    queryFn: () => api.get<FinancialEntry[]>('/finance/entries', params),
    placeholderData: keepPreviousData,
    ...LIVE,
    enabled,
  });
}

export function useSummary(month: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.summary(month),
    queryFn: () => api.get<MonthlySummary>('/finance/summary', { month }),
    placeholderData: keepPreviousData,
    ...LIVE,
    enabled,
  });
}

export function usePaymentSettings(enabled = true) {
  return useQuery({ queryKey: queryKeys.paymentSettings, queryFn: () => api.get<PaymentSettings>('/clinic/payments'), enabled });
}

export function useClinic() {
  return useQuery({ queryKey: queryKeys.clinic, queryFn: () => api.get<ClinicSettings>('/clinic') });
}

export function useAvailability(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.availability(userId ?? ''),
    queryFn: () => api.get<AvailabilityItem[]>(`/users/${userId}/availability`),
    enabled: !!userId,
  });
}

export function useDashboardActivity() {
  return useQuery({ queryKey: ['dashboard', 'activity'], queryFn: () => api.get<ActivityItem[]>('/dashboard/activity'), ...LIVE });
}

export function useDashboardFinance(enabled: boolean) {
  return useQuery({ queryKey: ['dashboard', 'finance'], queryFn: () => api.get<DashboardFinance>('/dashboard/finance'), enabled, ...LIVE });
}

/** Planos, preços e dias de teste mostrados na página de apresentação e no cadastro (sem login). */
export function usePublicPricing() {
  return useQuery({ queryKey: ['public-pricing'], queryFn: () => api.get<PublicPricing>('/public/billing/pricing'), staleTime: 5 * 60_000 });
}
