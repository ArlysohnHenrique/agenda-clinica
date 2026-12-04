import { describe, expect, it } from '@jest/globals';
import { currentStep, generateTotpSecret, totpCode, verifyTotp } from './totp';

// Segredo do RFC 6238 ("12345678901234567890") em base32.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('TOTP', () => {
  it('gera os códigos do RFC 6238 (6 últimos dígitos)', () => {
    expect(totpCode(RFC_SECRET, currentStep(59_000))).toBe('287082');
    expect(totpCode(RFC_SECRET, currentStep(1_111_111_109_000))).toBe('081804');
    expect(totpCode(RFC_SECRET, currentStep(2_000_000_000_000))).toBe('279037');
  });

  it('aceita o código atual e o vizinho, recusa os demais', () => {
    const secret = generateTotpSecret();
    const now = 1_700_000_000_000;
    const step = currentStep(now);
    expect(verifyTotp(secret, totpCode(secret, step), null, now)).toBe(step);
    expect(verifyTotp(secret, totpCode(secret, step - 1), null, now)).toBe(step - 1);
    expect(verifyTotp(secret, totpCode(secret, step - 3), null, now)).toBeNull();
    expect(verifyTotp(secret, 'abc123', null, now)).toBeNull();
  });

  it('o mesmo código não vale duas vezes', () => {
    const secret = generateTotpSecret();
    const now = 1_700_000_000_000;
    const step = currentStep(now);
    expect(verifyTotp(secret, totpCode(secret, step), step, now)).toBeNull();
  });
});
