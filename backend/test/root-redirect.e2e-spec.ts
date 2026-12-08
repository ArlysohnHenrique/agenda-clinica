/**
 * Raiz do site entregue pela própria API (STATIC_DIR): quem não tem sessão vai para /conheca pelo servidor,
 * sem redirecionamento no navegador (o Google Ads reprova anúncios que levam a páginas assim).
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';

describe('raiz do site (e2e)', () => {
  let app: NestExpressApplication;
  const dir = mkdtempSync(join(tmpdir(), 'senspsi-site-'));

  beforeAll(async () => {
    writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><title>SensPsi</title></head><body><div id="root"></div></body></html>');
    process.env.STATIC_DIR = dir;
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    delete process.env.STATIC_DIR;
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('sem sessão: 302 para /conheca, mantendo os parâmetros do anúncio', async () => {
    const res = await request(app.getHttpServer()).get('/?gclid=abc&utm_source=google').expect(302);
    expect(res.headers.location).toBe('/conheca?gclid=abc&utm_source=google');
  });

  it('/conheca abre direto, com o conteúdo para robôs e o Google liberado', async () => {
    const res = await request(app.getHttpServer()).get('/conheca').expect(200);
    expect(res.text).toContain('Gestão de consultórios de psicologia');
    expect(res.headers['content-security-policy']).toContain('https://www.googletagmanager.com');
  });

  it('com sessão (ou o marcador dela): a raiz mostra o sistema, sem o conteúdo da apresentação', async () => {
    for (const cookie of ['has_session=1', 'access_token=x']) {
      const res = await request(app.getHttpServer()).get('/').set('Cookie', cookie).expect(200);
      expect(res.text).toContain('<div id="root"></div>');
    }
  });

  it('dentro do sistema o Google continua bloqueado', async () => {
    const res = await request(app.getHttpServer()).get('/agenda').expect(200);
    expect(res.headers['content-security-policy']).not.toContain('googletagmanager');
  });
});
