/**
 * Confirmação de e-mail no cadastro (EMAIL_PROVIDER=log: os e-mails ficam guardados, nada sai do servidor).
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import type { EmailMessage } from '../src/email/email.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
let ipCounter = 0;
/** Cada cadastro vem de um "IP" diferente (X-Real-IP), por causa do limite de 3 cadastros por hora por IP. */
const fromNewIp = () => ({ ...H, 'X-Real-IP': `198.51.100.${++ipCounter}` });

describe('confirmação de e-mail no cadastro (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let outbox: EmailMessage[];
  let applyRetention: () => Promise<void>;

  const server = () => request(app.getHttpServer());
  const register = (email: string, clinicName = 'Clínica Confirmada') =>
    server().post('/api/auth/register').set(fromNewIp()).send({ clinicName, name: 'Dra. Confirma', email, password: PASSWORD });
  const lastTokenFor = (email: string): string => {
    const message = [...outbox].reverse().find((m) => m.to === email && m.text.includes('token='));
    const token = message?.text.match(/token=([A-Za-z0-9_-]{43})/)?.[1];
    expect(token).toBeTruthy();
    return token as string;
  };

  beforeAll(async () => {
    process.env.EMAIL_PROVIDER = 'log';
    process.env.CLIENT_IP_HEADER = 'x-real-ip';
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { EmailService } = await import('../src/email/email.service');
    const { MaintenanceService } = await import('../src/maintenance/maintenance.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    outbox = app.get(EmailService).outbox;
    const maintenance = app.get(MaintenanceService);
    applyRetention = () => maintenance.applyRetention();
    prisma = new PrismaClient();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  const emailA = `confirma-a-${unique}@teste.local`;

  it('cadastro novo: não entra direto, recebe o link e não consegue fazer login antes de confirmar', async () => {
    const res = await register(emailA).expect(202);
    expect(res.body).toEqual({ pending: true });
    expect(res.headers['set-cookie']).toBeUndefined();

    const message = outbox.find((m) => m.to === emailA);
    expect(message?.subject).toContain('Confirme');
    expect(message?.text).toContain('/confirmar-email?token=');

    const login = await server().post('/api/auth/login').set(fromNewIp()).send({ email: emailA, password: PASSWORD }).expect(403);
    expect(login.body.message).toContain('Confirme seu e-mail');
    // Senha errada continua com a mensagem genérica (não revela que o cadastro existe).
    const wrong = await server().post('/api/auth/login').set(fromNewIp()).send({ email: emailA, password: 'outraSenha123' }).expect(401);
    expect(wrong.body.message).toBe('E-mail ou senha inválidos');
  });

  it('o link confirma, já entra na conta e é de uso único', async () => {
    const token = lastTokenFor(emailA);
    const agent = request.agent(app.getHttpServer());
    const res = await agent.post('/api/auth/verify-email').set(fromNewIp()).send({ token }).expect(200);
    expect(res.body.email).toBe(emailA);
    await agent.get('/api/auth/me').expect(200);

    await server().post('/api/auth/verify-email').set(fromNewIp()).send({ token }).expect(400);
    await server().post('/api/auth/login').set(fromNewIp()).send({ email: emailA, password: PASSWORD }).expect(200);
  });

  it('cadastrar um e-mail que já tem conta responde igual, não cria nada e avisa o dono por e-mail', async () => {
    const before = await prisma.clinic.count();
    const res = await register(emailA, 'Clínica Intrusa').expect(202);
    expect(res.body).toEqual({ pending: true });
    expect(await prisma.clinic.count()).toBe(before);
    expect(outbox.at(-1)).toMatchObject({ to: emailA, subject: 'Você já tem uma conta na Agenda Clínica' });
    expect(outbox.at(-1)?.text).not.toContain('token=');
  });

  it('novo cadastro pendente com o mesmo e-mail substitui o anterior (ninguém "reserva" o e-mail de outra pessoa)', async () => {
    const emailB = `confirma-b-${unique}@teste.local`;
    await register(emailB, 'Primeira tentativa').expect(202);
    const firstToken = lastTokenFor(emailB);
    await register(emailB, 'Segunda tentativa').expect(202);
    const secondToken = lastTokenFor(emailB);

    const users = await prisma.user.findMany({ where: { email: emailB }, include: { clinic: true } });
    expect(users).toHaveLength(1);
    expect(users[0].clinic.name).toBe('Segunda tentativa');
    await server().post('/api/auth/verify-email').set(fromNewIp()).send({ token: firstToken }).expect(400);
    await server().post('/api/auth/verify-email').set(fromNewIp()).send({ token: secondToken }).expect(200);
  });

  it('reenviar o link responde igual para qualquer e-mail e invalida o link anterior', async () => {
    const emailC = `confirma-c-${unique}@teste.local`;
    await register(emailC).expect(202);
    const oldToken = lastTokenFor(emailC);
    const sentBefore = outbox.length;

    await server().post('/api/auth/resend-verification').set(fromNewIp()).send({ email: `ninguem-${unique}@teste.local` }).expect(204);
    await server().post('/api/auth/resend-verification').set(fromNewIp()).send({ email: emailA }).expect(204); // já confirmado
    expect(outbox.length).toBe(sentBefore);

    await server().post('/api/auth/resend-verification').set(fromNewIp()).send({ email: emailC }).expect(204);
    expect(outbox.length).toBe(sentBefore + 1);
    const newToken = lastTokenFor(emailC);
    expect(newToken).not.toBe(oldToken);
    await server().post('/api/auth/verify-email').set(fromNewIp()).send({ token: oldToken }).expect(400);
  });

  it('link com formato inválido ou vencido é recusado', async () => {
    await server().post('/api/auth/verify-email').set(fromNewIp()).send({ token: 'curto' }).expect(400);
    const emailD = `confirma-d-${unique}@teste.local`;
    await register(emailD).expect(202);
    const token = lastTokenFor(emailD);
    await prisma.user.update({ where: { email: emailD }, data: { emailTokenExpiresAt: new Date(Date.now() - 1000) } });
    await server().post('/api/auth/verify-email').set(fromNewIp()).send({ token }).expect(400);
  });

  it('cadastros nunca confirmados somem depois de 7 dias; contas confirmadas ficam', async () => {
    const emailE = `confirma-e-${unique}@teste.local`;
    await register(emailE).expect(202);
    await prisma.user.update({ where: { email: emailE }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
    await prisma.user.update({ where: { email: emailA }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });

    await applyRetention();

    expect(await prisma.user.findUnique({ where: { email: emailE } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { email: emailA } })).not.toBeNull();
  });
});
