import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Criptografia de campos sensíveis com AES-256-GCM (confidencialidade + integridade).
 * Formato salvo: "v1.<iv>.<tag>.<texto cifrado>", tudo em base64url.
 * O prefixo de versão permite trocar a chave/algoritmo no futuro sem perder dados antigos.
 */
const VERSION = 'v1';
const IV_BYTES = 12;

export function encryptText(plain: string, key: Buffer): string {
  assertKey(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

export function decryptText(payload: string, key: Buffer): string {
  assertKey(key);
  const [version, iv, tag, data] = payload.split('.');
  if (version !== VERSION || !iv || !tag || data === undefined) {
    throw new Error('Formato de dado criptografado desconhecido');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

/** Hash de tokens aleatórios longos (alta entropia, então SHA-256 basta). */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

function assertKey(key: Buffer): void {
  if (key.length !== 32) throw new Error('A chave precisa ter 32 bytes');
}
