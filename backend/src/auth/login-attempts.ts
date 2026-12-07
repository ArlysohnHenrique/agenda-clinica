/**
 * Controle de senhas erradas no login, em memória.
 *
 * Antes, 5 senhas erradas bloqueavam a CONTA por 15 minutos: qualquer pessoa que soubesse o e-mail
 * de alguém conseguia mantê-la bloqueada para sempre. Agora:
 * - o bloqueio vale para o par e-mail + IP: quem erra é que fica bloqueado, não o dono da conta;
 * - contra tentativas espalhadas por muitos IPs, o e-mail é bloqueado para todos só depois de
 *   muitas senhas erradas em uma hora (com o limite por IP, isso exige dezenas de IPs diferentes).
 * Somado ao limite de requisições por IP e ao custo do Argon2.
 */
export interface LoginAttemptsOptions {
  maxPerIp: number;
  maxPerEmail: number;
  lockMs: number;
  windowMs: number;
  maxEntries: number;
}

const DEFAULTS: LoginAttemptsOptions = {
  maxPerIp: 5,
  maxPerEmail: 100,
  lockMs: 15 * 60_000,
  windowMs: 60 * 60_000,
  maxEntries: 20_000,
};

interface Entry {
  fails: number;
  windowStart: number;
  lockedUntil: number;
}

export class LoginAttempts {
  private readonly options: LoginAttemptsOptions;
  private readonly entries = new Map<string, Entry>();

  constructor(options: Partial<LoginAttemptsOptions> = {}) {
    this.options = { ...DEFAULTS, ...options };
  }

  isLocked(email: string, ip: string, now = Date.now()): boolean {
    return [this.pairKey(email, ip), this.emailKey(email)].some((key) => (this.entries.get(key)?.lockedUntil ?? 0) > now);
  }

  fail(email: string, ip: string, now = Date.now()): void {
    this.bump(this.pairKey(email, ip), this.options.maxPerIp, now);
    this.bump(this.emailKey(email), this.options.maxPerEmail, now);
    this.prune(now);
  }

  /** Login certo zera as tentativas daquele IP (as do e-mail seguem contando, por serem de outros IPs). */
  succeed(email: string, ip: string): void {
    this.entries.delete(this.pairKey(email, ip));
  }

  private bump(key: string, max: number, now: number): void {
    let entry = this.entries.get(key);
    if (!entry || (now - entry.windowStart > this.options.windowMs && entry.lockedUntil <= now)) {
      entry = { fails: 0, windowStart: now, lockedUntil: 0 };
    }
    entry.fails += 1;
    if (entry.fails >= max) {
      entry.lockedUntil = now + this.options.lockMs;
      entry.fails = 0;
      entry.windowStart = now;
    }
    // Reinsere para manter a ordem do Map do mais antigo ao mais recente (usada no prune).
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  /** Limita a memória: remove o que expirou e, se ainda estiver cheio, os registros mais antigos. */
  private prune(now: number): void {
    if (this.entries.size <= this.options.maxEntries) return;
    for (const [key, entry] of this.entries) {
      if (entry.lockedUntil <= now && now - entry.windowStart > this.options.windowMs) this.entries.delete(key);
    }
    for (const key of this.entries.keys()) {
      if (this.entries.size <= this.options.maxEntries) break;
      this.entries.delete(key);
    }
  }

  /** Senha redefinida pelo link do e-mail: o dono provou ser dono, então zera os bloqueios deste e-mail. */
  clearEmail(email: string): void {
    const suffix = `|${email.toLowerCase()}`;
    this.entries.delete(this.emailKey(email));
    for (const key of this.entries.keys()) if (key.endsWith(suffix)) this.entries.delete(key);
  }

  private pairKey(email: string, ip: string): string {
    return `ip:${ip}|${email.toLowerCase()}`;
  }

  private emailKey(email: string): string {
    return `email:${email.toLowerCase()}`;
  }
}
