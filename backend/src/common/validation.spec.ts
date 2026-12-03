import { describe, expect, it } from '@jest/globals';
import { isValidCpf, PASSWORD_REGEX } from './validation';

describe('validações', () => {
  it('valida CPF pelos dígitos verificadores', () => {
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('52998224724')).toBe(false);
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('123')).toBe(false);
  });

  it('exige senha com 10+ caracteres, letras e números', () => {
    expect(PASSWORD_REGEX.test('senhaforte123')).toBe(true);
    expect(PASSWORD_REGEX.test('curta1')).toBe(false);
    expect(PASSWORD_REGEX.test('somenteletrasaqui')).toBe(false);
    expect(PASSWORD_REGEX.test('12345678901')).toBe(false);
  });
});
