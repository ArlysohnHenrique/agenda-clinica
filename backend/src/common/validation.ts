import { Transform } from 'class-transformer';

/** Senha forte: 10 a 128 caracteres, com letra e número. */
export const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{10,128}$/;
export const PASSWORD_MESSAGE = 'A senha deve ter de 10 a 128 caracteres, com letras e números';

/** Remove espaços nas pontas de textos recebidos. */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));

/**
 * Campo de texto opcional: remove espaços e transforma texto vazio em null,
 * permitindo que o usuário apague o valor numa edição.
 */
export const OptionalText = () =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

/** Normaliza e-mail: sem espaços e em minúsculas. Texto vazio vira null. */
export const NormalizeEmail = () =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const email = value.trim().toLowerCase();
    return email.length > 0 ? email : null;
  });

/** Mantém apenas dígitos (CPF, telefone). Texto vazio vira null. */
export const OnlyDigits = () =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const digits = value.replace(/\D/g, '');
    return digits.length > 0 ? digits : null;
  });

/** Valida CPF pelos dígitos verificadores. */
export function isValidCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const digits = cpf.split('').map(Number);
  const checkDigit = (length: number): number => {
    const sum = digits.slice(0, length).reduce((acc, d, i) => acc + d * (length + 1 - i), 0);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return checkDigit(9) === digits[9] && checkDigit(10) === digits[10];
}
