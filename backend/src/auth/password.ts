import * as argon2 from 'argon2';

// Argon2id com os parâmetros mínimos recomendados pela OWASP.
const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/**
 * Hash usado quando o e-mail não existe, para que a resposta demore o mesmo tempo
 * e não revele quais e-mails estão cadastrados.
 */
let dummyHash: Promise<string> | undefined;
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword('senha-inexistente-para-tempo-constante');
  return dummyHash;
}
