import { describe, expect, it } from 'vitest';
import { grossUp } from './fees';

describe('grossUp (repasse da taxa)', () => {
  it('cobra o suficiente para a clínica receber o valor cheio', () => {
    expect(grossUp(20000, 99)).toBe(20200);
    expect(grossUp(20000, 498)).toBe(21049);
    expect(21049 - Math.round((21049 * 498) / 10_000)).toBeGreaterThanOrEqual(20000);
  });
  it('sem taxa, não muda o valor', () => {
    expect(grossUp(15000, 0)).toBe(15000);
  });
});
