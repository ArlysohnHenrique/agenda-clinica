import { describe, expect, it } from '@jest/globals';
import { summarize, SummaryEntry } from './summary';

const marina = { id: 'u1', name: 'Marina' };
const rafael = { id: 'u2', name: 'Rafael' };
const entry = (e: Partial<SummaryEntry>): SummaryEntry => ({
  type: 'INCOME',
  amountCents: 0,
  method: 'PIX',
  category: 'Consulta',
  date: new Date('2026-12-01T00:00:00Z'),
  professional: null,
  ...e,
});

describe('resumo financeiro do mês', () => {
  const result = summarize(
    [
      entry({ amountCents: 15000, professional: marina }),
      entry({ amountCents: 20000, method: 'CREDIT_CARD', professional: rafael }),
      entry({ amountCents: 15000, professional: marina, date: new Date('2026-12-02T00:00:00Z') }),
      entry({ type: 'EXPENSE', amountCents: 8000, category: 'Aluguel', date: new Date('2026-12-02T00:00:00Z') }),
    ],
    ['COMPLETED', 'COMPLETED', 'COMPLETED', 'NO_SHOW', 'CANCELED'],
  );

  it('soma entradas, saídas e saldo', () => {
    expect([result.incomeCents, result.expenseCents, result.balanceCents]).toEqual([50000, 8000, 42000]);
  });

  it('agrupa por forma de pagamento e por profissional, do maior para o menor', () => {
    expect(result.incomeByMethod).toEqual([
      { method: 'PIX', cents: 30000 },
      { method: 'CREDIT_CARD', cents: 20000 },
    ]);
    expect(result.incomeByProfessional.map((p) => [p.name, p.cents])).toEqual([
      ['Marina', 30000],
      ['Rafael', 20000],
    ]);
  });

  it('agrupa despesas por categoria e monta a série diária', () => {
    expect(result.expenseByCategory).toEqual([{ category: 'Aluguel', cents: 8000 }]);
    expect(result.daily).toEqual([
      { date: '2026-12-01', incomeCents: 35000, expenseCents: 0 },
      { date: '2026-12-02', incomeCents: 15000, expenseCents: 8000 },
    ]);
  });

  it('calcula comparecimento ignorando cancelamentos', () => {
    expect(result.appointments).toEqual({ total: 5, completed: 3, canceled: 1, noShow: 1, attendanceRate: 75 });
  });

  it('não divide por zero sem atendimentos', () => {
    expect(summarize([], []).appointments.attendanceRate).toBeNull();
  });
});
