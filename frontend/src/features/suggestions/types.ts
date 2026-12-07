export type SuggestionStatus = 'PENDING' | 'OPEN' | 'PLANNED' | 'IN_PROGRESS' | 'DONE' | 'REJECTED' | 'MERGED';
export type SuggestionCategory = 'AGENDA' | 'PATIENTS' | 'RECORDS' | 'FINANCE' | 'ONLINE' | 'OTHER';

export interface SuggestionCard {
  id: string;
  title: string;
  description: string;
  category: SuggestionCategory;
  status: SuggestionStatus;
  eta: string | null;
  reply: string | null;
  votes: number;
  votedByMe: boolean;
  mine: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  mergedInto?: { id: string; title: string } | null;
}

export interface SuggestionBoard {
  board: SuggestionCard[];
  mine: SuggestionCard[];
  updatedAt: string | null;
}

export interface PlatformSuggestion extends Omit<SuggestionCard, 'votedByMe' | 'mine' | 'mergedInto'> {
  clinic: { id: string; name: string } | null;
  author: { name: string; email: string } | null;
  mergedInto: { id: string; title: string } | null;
}

export const CATEGORY_LABEL: Record<SuggestionCategory, string> = {
  AGENDA: 'Agenda',
  PATIENTS: 'Pacientes',
  RECORDS: 'Prontuário e documentos',
  FINANCE: 'Financeiro',
  ONLINE: 'Agendamento e pagamento online',
  OTHER: 'Outros',
};

export const STATUS_LABEL: Record<SuggestionStatus, string> = {
  PENDING: 'Aguardando aprovação',
  OPEN: 'Sugestões',
  PLANNED: 'Próximos passos',
  IN_PROGRESS: 'Em desenvolvimento',
  DONE: 'Entregue',
  REJECTED: 'Não aprovada',
  MERGED: 'Juntada com outra',
};

export const STATUS_BADGE: Record<SuggestionStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-700',
  OPEN: 'bg-sky-50 text-sky-700',
  PLANNED: 'bg-violet-50 text-violet-700',
  IN_PROGRESS: 'bg-orange-50 text-orange-700',
  DONE: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-slate-100 text-slate-600',
  MERGED: 'bg-slate-100 text-slate-600',
};

export const suggestionKeys = {
  board: ['suggestions'] as const,
  platform: ['platform', 'suggestions'] as const,
};
