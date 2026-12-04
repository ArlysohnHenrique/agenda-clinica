import { describe, expect, it } from '@jest/globals';
import { effectivePlan, nextPeriod } from './plans';

const NOW = new Date('2026-12-10T12:00:00.000Z');

describe('planos', () => {
  it('plano pago vencido vale como Gratuito', () => {
    expect(effectivePlan({ plan: 'PROFESSIONAL', planExpiresAt: new Date('2026-12-01T00:00:00Z') }, NOW)).toBe('FREE');
    expect(effectivePlan({ plan: 'PROFESSIONAL', planExpiresAt: new Date('2027-01-01T00:00:00Z') }, NOW)).toBe('PROFESSIONAL');
    expect(effectivePlan({ plan: 'CLINIC', planExpiresAt: null }, NOW)).toBe('CLINIC');
  });

  it('renovação do mesmo plano soma ao fim do período', () => {
    const p = nextPeriod({ plan: 'PROFESSIONAL', planExpiresAt: new Date('2026-12-20T12:00:00Z') }, 'PROFESSIONAL', 'MONTHLY', NOW);
    expect(p.start.toISOString()).toBe('2026-12-20T12:00:00.000Z');
    expect(p.end.toISOString()).toBe('2027-01-20T12:00:00.000Z');
  });

  it('plano novo ou vencido começa agora; anual soma 12 meses', () => {
    const p = nextPeriod({ plan: 'PROFESSIONAL', planExpiresAt: new Date('2026-12-20T12:00:00Z') }, 'CLINIC', 'ANNUAL', NOW);
    expect(p.start).toEqual(NOW);
    expect(p.end.toISOString()).toBe('2027-12-10T12:00:00.000Z');
  });

  it('fim de mês não pula para o mês seguinte', () => {
    const p = nextPeriod({ plan: 'FREE', planExpiresAt: null }, 'PROFESSIONAL', 'MONTHLY', new Date('2027-01-31T10:00:00Z'));
    expect(p.end.toISOString()).toBe('2027-02-28T10:00:00.000Z');
  });
});
