/**
 * "Esqueci minha senha" (EMAIL_PROVIDER=log: os e-mails ficam guardados, nada sai do servidor).
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import type { EmailMessage, EmailService as EmailServiceType } from '../src/email/email.service';
import type { DemoService as DemoServiceType } from '../src/demo/demo.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const NEW_PASSWORD = 'outraSenha456';
let ipCounter = 0;
/** Cada pedido vem de um "IP" diferente (X-Real-IP), por causa dos limites por IP. */
const fromNewIp = () => ({ ...H, 'X-Real-IP': `203.0.113.${++ipCounter}` });

describe('esqueci minha senha (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let outbox: EmailMessage[];
  let emailService: EmailServiceType;
  let demo: DemoServiceType;

  const server = () => request(app.getHttpServer());
  const forgot = (email: string) => server().post('/api/auth/forgot-password').set(fromNewIp()).send({ email });
  const reset = (token: string, password = NEW_PASSWORD) => server().post('/api/auth/reset-password').set(fromNewIp()).send({ token, password });
  const login = (email: string, password: string) => server().post('/api/auth/login').set(fromNewIp()).send({ email, password });
  const resetTokenFor = (email: string): string | undefined => {
    const message = [...outbox].reverse().find((m) => m.to === email && m.text.includes('/nova-senha?token='));
    return message?.text.match(/token=([A-Za-z0-9_-]{43})/)?.[1];
  };
  /** Cadastra e confirma o e-mail: devolve o "navegador" já logado. */
  const createAccount = async (email: string) => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/register').set(fromNewIp()).send({ clinicName: 'Clínica Senha', name: 'Dra. Senha', email, password: PASSWORD }).expect(202);
    const message = [...outbox].reverse().find((m) => m.to === email && m.text.includes('/confirmar-email?token='));
    const token = message?.text.match(/token=([A-Za-z0-9_-]{43})/)?.[1];
    await agent.post('/api/auth/verify-email').set(fromNewIp()).send({ token }).expect(200);
    return agent;
  };

  beforeAll(async () => {
    process.env.EMAIL_PROVIDER = 'log';
    process.env.CLIENT_IP_HEADER = 'x-real-ip';
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { EmailService } = await import('../src/email/email.service');
    const { DemoService } = await import('../src/demo/demo.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    emailService = app.get(EmailService);
    outbox = emailService.outbox;
    demo = app.get(DemoService);
    prisma = new PrismaClient();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('e-mail sem conta: responde igual e não manda nada', async () => {
    const before = outbox.length;
    await forgot(`ninguem-${unique}@teste.local`).expect(204);
    expect(outbox.length).toBe(before);
  });

  it('pede, recebe o link, troca a senha: sessões antigas caem e só a senha nova entra', async () => {
    const email = `senha-a-${unique}@teste.local`;
    const agent = await createAccount(email);
    await agent.get('/api/auth/me').expect(200);

    await forgot(email).expect(204);
    const token = resetTokenFor(email);
    expect(token).toBeTruthy();
    const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(stored.passwordResetTokenHash).not.toBe(token); // guarda só o hash
    expect(stored.passwordResetExpiresAt!.getTime()).toBeLessThanOrEqual(Date.now() + 3_600_000 + 5_000);

    // Pedir não muda nada sozinho: a senha antiga continua valendo até usar o link.
    await login(email, PASSWORD).expect(200);

    await reset(token!, 'fraca').expect(400);
    await reset(token!).expect(204);

    await agent.get('/api/auth/me').expect(401);
    await login(email, PASSWORD).expect(401);
    await login(email, NEW_PASSWORD).expect(200);
    expect(outbox.at(-1)).toMatchObject({ to: email, subject: 'Sua senha foi alterada' });

    // Uso único.
    await reset(token!, 'maisUmaSenha789').expect(400);
    const audit = await prisma.auditLog.findFirst({ where: { userId: stored.id, action: 'PASSWORD_RESET' } });
    expect(audit).not.toBeNull();
  });

  it('link vencido, inventado ou substituído por um pedido mais novo é recusado', async () => {
    const email = `senha-b-${unique}@teste.local`;
    await createAccount(email);
    await reset('x'.repeat(43)).expect(400);
    await reset('curto').expect(400);

    await forgot(email).expect(204);
    const first = resetTokenFor(email)!;
    await forgot(email).expect(204);
    const second = resetTokenFor(email)!;
    expect(second).not.toBe(first);
    await reset(first).expect(400);

    await prisma.user.update({ where: { email }, data: { passwordResetExpiresAt: new Date(Date.now() - 1000) } });
    await reset(second).expect(400);
    await login(email, PASSWORD).expect(200);
  });

  it('cadastro não confirmado, conta desativada e conta demo não recebem o link', async () => {
    const pending = `senha-c-${unique}@teste.local`;
    await server().post('/api/auth/register').set(fromNewIp()).send({ clinicName: 'Pendente', name: 'Dra. P', email: pending, password: PASSWORD }).expect(202);
    const inactive = `senha-d-${unique}@teste.local`;
    await createAccount(inactive);
    await prisma.user.update({ where: { email: inactive }, data: { active: false } });
    const demoEmail = `senha-e-${unique}@teste.local`;
    await createAccount(demoEmail);

    const spy = jest.spyOn(demo, 'isDemoEmail').mockImplementation((e: string) => e === demoEmail);
    try {
      const before = outbox.length;
      await forgot(pending).expect(204);
      await forgot(inactive).expect(204);
      await forgot(demoEmail).expect(204);
      expect(outbox.length).toBe(before);
    } finally {
      spy.mockRestore();
    }
  });

  it('sem envio de e-mail configurado: avisa que a recuperação não está disponível', async () => {
    const spy = jest.spyOn(emailService, 'enabled', 'get').mockReturnValue(false);
    try {
      const res = await forgot(`qualquer-${unique}@teste.local`).expect(503);
      expect(res.body.message).toContain('não está disponível');
    } finally {
      spy.mockRestore();
    }
  });

  it('pedidos sem o cabeçalho anti-CSRF são recusados', async () => {
    await server().post('/api/auth/forgot-password').send({ email: `x-${unique}@teste.local` }).expect(403);
  });
});
