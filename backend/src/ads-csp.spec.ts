import { describe, expect, it } from '@jest/globals';
import { ADS_CSP, ADS_PATHS, hasSession } from './app.setup';

describe('liberação do Google nas páginas públicas', () => {
  it('só nas páginas públicas, nunca dentro do sistema nem nas páginas do paciente', () => {
    expect([...ADS_PATHS].sort()).toEqual(['/', '/cadastro', '/conheca', '/login', '/privacidade', '/termos']);
    for (const path of ['/agenda', '/pacientes', '/agendar/x', '/pagar/x', '/paciente/x', '/formulario/x']) expect(ADS_PATHS.has(path)).toBe(false);
  });

  it('mantém a política padrão e acrescenta só o Google', () => {
    expect(ADS_CSP).toContain("default-src 'self'");
    expect(ADS_CSP).toContain("object-src 'none'");
    expect(ADS_CSP).toContain("frame-ancestors 'self'");
    expect(ADS_CSP).toMatch(/script-src 'self' https:\/\/www\.googletagmanager\.com/);
    expect(ADS_CSP).not.toContain('unsafe-eval');
    expect(ADS_CSP).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });
});

describe('raiz do site', () => {
  const req = (cookies: Record<string, string>) => ({ cookies }) as unknown as Parameters<typeof hasSession>[0];

  it('sem sessão vai para a apresentação; com sessão (ou o marcador) mostra o sistema', () => {
    expect(hasSession(req({}))).toBe(false);
    expect(hasSession(req({ outro: 'x' }))).toBe(false);
    expect(hasSession(req({ access_token: 'abc' }))).toBe(true);
    expect(hasSession(req({ has_session: '1' }))).toBe(true);
  });
});
