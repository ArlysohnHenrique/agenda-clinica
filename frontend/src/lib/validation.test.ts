import { describe, expect, it } from 'vitest';
import { isValidCpf, passwordSchema } from './validation';

describe('validações do formulário', () => {
  it('aceita CPF com ou sem máscara e recusa inválidos', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('529.982.247-24')).toBe(false);
  });

  it('aplica a mesma regra de senha do servidor', () => {
    expect(passwordSchema.safeParse('senhaforte123').success).toBe(true);
    expect(passwordSchema.safeParse('curta1').success).toBe(false);
    expect(passwordSchema.safeParse('semnumeroaqui').success).toBe(false);
  });
});
