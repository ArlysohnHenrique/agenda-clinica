import { createCipheriv, createDecipheriv, randomBytes, scryptSync, type CipherGCM } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

/**
 * Arquivo de backup do SensPsi (.spbk):
 *   "SPBK" | versão (1 byte) | sal (16) | iv (12) | dados (gzip de JSON por linha, AES-256-GCM) | tag (16)
 * A chave vem da senha digitada no painel (scrypt). Sem a senha, o arquivo não pode ser lido, e qualquer
 * alteração ou corte no arquivo é detectada pela tag. O script scripts/restaurar-backup.mjs lê este formato.
 */
export const BACKUP_MAGIC = Buffer.from('SPBK');
export const BACKUP_VERSION = 1;
export const BACKUP_HEADER_BYTES = 4 + 1 + 16 + 12;
export const BACKUP_TAG_BYTES = 16;
/** Custo do scrypt: ~64 MB de memória, para dificultar a tentativa de senhas. */
const SCRYPT = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export function backupKey(password: string, salt: Buffer): Buffer {
  return scryptSync(password.normalize('NFKC'), salt, 32, SCRYPT);
}

/** Cabeçalho + cifra para escrever um backup novo. A tag (cipher.getAuthTag()) vai no fim do arquivo. */
export function createBackupCipher(password: string): { header: Buffer; cipher: CipherGCM } {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header = Buffer.concat([BACKUP_MAGIC, Buffer.from([BACKUP_VERSION]), salt, iv]);
  const cipher = createCipheriv('aes-256-gcm', backupKey(password, salt), iv);
  return { header, cipher };
}

/** Abre um backup inteiro em memória (usado nos testes). Lança erro se a senha estiver errada ou o arquivo alterado. */
export function openBackup(file: Buffer, password: string): string {
  if (file.length < BACKUP_HEADER_BYTES + BACKUP_TAG_BYTES || !file.subarray(0, 4).equals(BACKUP_MAGIC)) {
    throw new Error('Não é um arquivo de backup do SensPsi');
  }
  if (file[4] !== BACKUP_VERSION) throw new Error(`Versão de backup desconhecida: ${file[4]}`);
  const salt = file.subarray(5, 21);
  const iv = file.subarray(21, 33);
  const decipher = createDecipheriv('aes-256-gcm', backupKey(password, salt), iv);
  decipher.setAuthTag(file.subarray(file.length - BACKUP_TAG_BYTES));
  const body = Buffer.concat([decipher.update(file.subarray(BACKUP_HEADER_BYTES, file.length - BACKUP_TAG_BYTES)), decipher.final()]);
  return gunzipSync(body).toString('utf8');
}
