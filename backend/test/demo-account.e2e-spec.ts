/**
 * Conta de demonstração pública (login divulgado no README).
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const demoEmail = `demo-${unique}@teste.local`;

describe('conta de demonstração pública (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    // A configuração é lida ao importar o AppModule: as variáveis vêm antes.
    process.env.DEMO_EMAILS = `outra@teste.local, ${demoEmail.toUpperCase()}`;
    process.env.GOOGLE_CLIENT_ID = 'cliente-de-teste.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'segredo-de-teste';
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('não troca a senha nem conecta o Google, mas usa o resto normalmente', async () => {
    const demo = request.agent(app.getHttpServer());
    await demo.post('/api/auth/register').set(H).send({ clinicName: 'Demo', name: 'Demo', email: demoEmail, password: PASSWORD }).expect(201);

    const password = await demo.post('/api/users/me/password').set(H).send({ currentPassword: PASSWORD, newPassword: 'outraSenha12345' }).expect(403);
    expect(password.body.message).toContain('demonstração');
    const google = await demo.post('/api/google/connect').set(H).expect(403);
    expect(google.body.message).toContain('demonstração');

    // A senha divulgada continua valendo.
    await request(app.getHttpServer()).post('/api/auth/login').set(H).send({ email: demoEmail, password: PASSWORD }).expect(200);

    await demo.patch('/api/users/me/profile').set(H).send({ docName: 'Dra. Demo' }).expect(200);
    await demo.post('/api/patients').set(H).send({ name: 'Paciente Fictício', consent: true }).expect(201);
  });
});
