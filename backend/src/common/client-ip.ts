import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

/**
 * IP do visitante vindo de um cabeçalho que a hospedagem preenche (ex.: Railway: X-Real-IP).
 *
 * No Railway, o X-Forwarded-For termina no IP de um servidor de borda do próprio Railway, que muda
 * a cada requisição: com "trust proxy", o req.ip virava esse servidor, e o limite de tentativas e o
 * bloqueio de login passavam a valer para todo mundo que chegasse pelo mesmo servidor.
 *
 * Só use com um cabeçalho que a hospedagem SOBRESCREVE: se ela repassasse o valor enviado pelo
 * visitante, qualquer um escolheria o próprio IP.
 */
export function trustedClientIp(header: string) {
  const name = header.toLowerCase();
  return (req: Request, _res: Response, next: NextFunction): void => {
    const value = req.headers[name];
    const ip = typeof value === 'string' ? value.trim() : undefined;
    if (ip && isIP(ip)) {
      // O limite de requisições (ThrottlerGuard) usa req.ips[0] quando existe: os dois precisam apontar para o visitante.
      Object.defineProperty(req, 'ip', { value: ip, configurable: true, enumerable: true });
      Object.defineProperty(req, 'ips', { value: [ip], configurable: true, enumerable: true });
    }
    next();
  };
}
