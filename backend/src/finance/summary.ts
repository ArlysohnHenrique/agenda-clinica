import type { AppointmentStatus, EntryType, PaymentMethod } from '@prisma/client';

export interface SummaryEntry {
  type: EntryType;
  amountCents: number;
  method: PaymentMethod;
  category: string;
  date: Date;
  professional: { id: string; name: string } | null;
}

export interface MonthlySummary {
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
  incomeByMethod: { method: PaymentMethod; cents: number }[];
  incomeByProfessional: { id: string | null; name: string; cents: number }[];
  expenseByCategory: { category: string; cents: number }[];
  daily: { date: string; incomeCents: number; expenseCents: number }[];
  appointments: {
    total: number;
    completed: number;
    canceled: number;
    noShow: number;
    /** Comparecimento = atendidos / (atendidos + faltas), em %. */
    attendanceRate: number | null;
  };
}

const sortDesc = <T extends { cents: number }>(rows: T[]) => rows.sort((a, b) => b.cents - a.cents);

/** Consolida os lançamentos (já sem os cancelados) e os status dos atendimentos de um mês. */
export function summarize(entries: SummaryEntry[], statuses: AppointmentStatus[]): MonthlySummary {
  let incomeCents = 0;
  let expenseCents = 0;
  const byMethod = new Map<PaymentMethod, number>();
  const byProfessional = new Map<string, { id: string | null; name: string; cents: number }>();
  const byCategory = new Map<string, number>();
  const daily = new Map<string, { incomeCents: number; expenseCents: number }>();

  for (const e of entries) {
    const day = e.date.toISOString().slice(0, 10);
    const bucket = daily.get(day) ?? { incomeCents: 0, expenseCents: 0 };
    if (e.type === 'INCOME') {
      incomeCents += e.amountCents;
      bucket.incomeCents += e.amountCents;
      byMethod.set(e.method, (byMethod.get(e.method) ?? 0) + e.amountCents);
      const key = e.professional?.id ?? 'none';
      const row = byProfessional.get(key) ?? { id: e.professional?.id ?? null, name: e.professional?.name ?? 'Sem profissional', cents: 0 };
      row.cents += e.amountCents;
      byProfessional.set(key, row);
    } else {
      expenseCents += e.amountCents;
      bucket.expenseCents += e.amountCents;
      byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amountCents);
    }
    daily.set(day, bucket);
  }

  const completed = statuses.filter((s) => s === 'COMPLETED').length;
  const noShow = statuses.filter((s) => s === 'NO_SHOW').length;

  return {
    incomeCents,
    expenseCents,
    balanceCents: incomeCents - expenseCents,
    incomeByMethod: sortDesc([...byMethod].map(([method, cents]) => ({ method, cents }))),
    incomeByProfessional: sortDesc([...byProfessional.values()]),
    expenseByCategory: sortDesc([...byCategory].map(([category, cents]) => ({ category, cents }))),
    daily: [...daily].map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date)),
    appointments: {
      total: statuses.length,
      completed,
      canceled: statuses.filter((s) => s === 'CANCELED').length,
      noShow,
      attendanceRate: completed + noShow > 0 ? Math.round((completed / (completed + noShow)) * 1000) / 10 : null,
    },
  };
}
