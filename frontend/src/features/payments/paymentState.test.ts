import { describe, expect, it } from 'vitest';
import { paymentState } from './PaymentActions';

const base = {
  priceCents: 15000,
  status: 'SCHEDULED' as const,
  financialEntries: [],
  package: null,
  patient: { id: 'p', name: 'Ana', phone: null, billingMode: 'PER_SESSION' as const },
};

describe('situação do pagamento da sessão', () => {
  it('avulsa: a receber até ter recebimento; cancelada ou sem valor não mostra nada', () => {
    expect(paymentState(base)).toBe('UNPAID');
    expect(paymentState({ ...base, financialEntries: [{ id: 'e' }] })).toBe('PAID');
    expect(paymentState({ ...base, status: 'CANCELED' })).toBeNull();
    expect(paymentState({ ...base, priceCents: null })).toBeNull();
  });

  it('pacote: pago ou a pagar, mesmo sem valor na sessão', () => {
    expect(paymentState({ ...base, priceCents: null, package: { id: 'k', sessions: 4, paidAt: '2026-12-01T00:00:00Z' } })).toBe('PACKAGE_PAID');
    expect(paymentState({ ...base, package: { id: 'k', sessions: 4, paidAt: null } })).toBe('PACKAGE_DUE');
  });

  it('mensalidade: entra na cobrança do mês; depois de pago, fica pago', () => {
    const monthly = { ...base, patient: { ...base.patient, billingMode: 'MONTHLY' as const } };
    expect(paymentState(monthly)).toBe('MONTHLY');
    expect(paymentState({ ...monthly, financialEntries: [{ id: 'e' }] })).toBe('PAID');
  });
});
