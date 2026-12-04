import { describe, expect, it } from '@jest/globals';
import { LoginAttempts } from './login-attempts';

const EMAIL = 'dra@clinica.com';
const T0 = 1_000_000;

describe('LoginAttempts', () => {
  it('bloqueia quem erra 5 vezes, mas só naquele IP', () => {
    const attempts = new LoginAttempts();
    for (let i = 0; i < 5; i++) attempts.fail(EMAIL, '1.1.1.1', T0);
    expect(attempts.isLocked(EMAIL, '1.1.1.1', T0)).toBe(true);
    // O dono da conta, em outro IP, continua entrando.
    expect(attempts.isLocked(EMAIL, '2.2.2.2', T0)).toBe(false);
  });

  it('o bloqueio por IP termina em 15 minutos', () => {
    const attempts = new LoginAttempts();
    for (let i = 0; i < 5; i++) attempts.fail(EMAIL, '1.1.1.1', T0);
    expect(attempts.isLocked(EMAIL, '1.1.1.1', T0 + 14 * 60_000)).toBe(true);
    expect(attempts.isLocked(EMAIL, '1.1.1.1', T0 + 15 * 60_000 + 1)).toBe(false);
  });

  it('login certo zera as tentativas do IP', () => {
    const attempts = new LoginAttempts();
    for (let i = 0; i < 4; i++) attempts.fail(EMAIL, '1.1.1.1', T0);
    attempts.succeed(EMAIL, '1.1.1.1');
    attempts.fail(EMAIL, '1.1.1.1', T0);
    expect(attempts.isLocked(EMAIL, '1.1.1.1', T0)).toBe(false);
  });

  it('muitas senhas erradas de muitos IPs bloqueiam o e-mail para todos', () => {
    const attempts = new LoginAttempts({ maxPerEmail: 20 });
    for (let i = 0; i < 20; i++) attempts.fail(EMAIL, `10.0.0.${i}`, T0);
    expect(attempts.isLocked(EMAIL, '9.9.9.9', T0)).toBe(true);
    expect(attempts.isLocked('outra@clinica.com', '9.9.9.9', T0)).toBe(false);
  });

  it('não cresce sem limite na memória', () => {
    const attempts = new LoginAttempts({ maxEntries: 50 });
    for (let i = 0; i < 500; i++) attempts.fail(`p${i}@x.com`, `10.0.${i % 250}.1`, T0);
    expect((attempts as unknown as { entries: Map<string, unknown> }).entries.size).toBeLessThanOrEqual(50);
  });
});
