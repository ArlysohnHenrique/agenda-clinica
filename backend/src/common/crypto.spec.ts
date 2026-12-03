import { describe, expect, it } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import { decryptText, encryptText, randomToken, sha256Hex } from './crypto';

describe('criptografia do prontuário (AES-256-GCM)', () => {
  const key = randomBytes(32);

  it('cifra e decifra preservando acentos e quebras de linha', () => {
    const text = 'Paciente relata ansiedade.\nConduta: retorno em 15 dias. Observação: ç ã é';
    expect(decryptText(encryptText(text, key), key)).toBe(text);
  });

  it('gera um texto cifrado diferente a cada vez (IV aleatório)', () => {
    expect(encryptText('igual', key)).not.toBe(encryptText('igual', key));
  });

  it('não guarda o texto em claro', () => {
    expect(encryptText('segredo clínico', key)).not.toContain('segredo');
  });

  it('recusa dado adulterado', () => {
    const parts = encryptText('registro', key).split('.');
    const data = Buffer.from(parts[3], 'base64url');
    data[0] ^= 0xff;
    parts[3] = data.toString('base64url');
    expect(() => decryptText(parts.join('.'), key)).toThrow();
  });

  it('recusa chave errada', () => {
    expect(() => decryptText(encryptText('registro', key), randomBytes(32))).toThrow();
  });

  it('recusa chave com tamanho errado', () => {
    expect(() => encryptText('x', randomBytes(16))).toThrow();
  });

  it('gera tokens longos e hashes estáveis', () => {
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
