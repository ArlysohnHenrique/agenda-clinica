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
  // Uma sessão só: o login tem limite de 5 tentativas por minuto por IP.
  let demo: ReturnType<typeof request.agent>;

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
    demo = request.agent(app.getHttpServer());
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

  it('visitante não mexe na equipe nem no que aparece na página pública (não dá para tirar a demo do ar)', async () => {
    // Criar outro administrador e, com ele, desativar a conta demo.
    const create = await demo
      .post('/api/users')
      .set(H)
      .send({ name: 'Intruso', email: `intruso-${unique}@teste.local`, password: 'senhaDoIntruso123', role: 'ADMIN' })
      .expect(403);
    expect(create.body.message).toContain('demonstração');
    const team = await demo.get('/api/users').expect(200);
    await demo.patch(`/api/users/${team.body[0].id}`).set(H).send({ name: 'Outro nome' }).expect(403);

    // Nome da clínica, endereço e desligar a página pública.
    const clinic = await demo.get('/api/clinic').expect(200);
    await demo.patch('/api/clinic').set(H).send({ name: 'Golpe S.A.' }).expect(403);
    await demo.patch('/api/clinic').set(H).send({ slug: `outro-${unique}` }).expect(403);
    await demo.patch('/api/clinic').set(H).send({ onlineBookingEnabled: false }).expect(403);
    // Reenviar os mesmos valores (o formulário manda tudo) e mexer no resto continua funcionando.
    await demo.patch('/api/clinic').set(H).send({ name: clinic.body.name, slug: clinic.body.slug, remindersEnabled: true }).expect(200);

    // A especialidade aparece na página pública.
    await demo.patch('/api/users/me/profile').set(H).send({ specialty: 'Golpista' }).expect(403);
  });

  it('senha errada não bloqueia a conta demo (o login divulgado continua valendo)', async () => {
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient();
    // Na quinta senha errada uma conta comum seria bloqueada; e um bloqueio antigo não vale para a demo.
    await prisma.user.update({ where: { email: demoEmail }, data: { failedLogins: 4, lockedUntil: new Date(Date.now() + 3_600_000) } });

    await request(app.getHttpServer()).post('/api/auth/login').set(H).send({ email: demoEmail, password: 'senhaErrada123' }).expect(401);
    await request(app.getHttpServer()).post('/api/auth/login').set(H).send({ email: demoEmail, password: PASSWORD }).expect(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: demoEmail } });
    await prisma.$disconnect();
    expect(user.lockedUntil).toBeNull();
    expect(user.failedLogins).toBe(0);
  });

  it('outro usuário da clínica demo também não conecta o Google', async () => {
    // Visitantes não criam usuários na demo; este vem direto do banco (como a equipe fictícia da recriação).
    const email = `visitante-${unique}@teste.local`;
    const { PrismaClient } = await import('@prisma/client');
    const { hashPassword } = await import('../src/auth/password');
    const prisma = new PrismaClient();
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: demoEmail } });
    await prisma.user.create({ data: { clinicId: owner.clinicId, name: 'Visitante', email, role: 'PROFESSIONAL', passwordHash: await hashPassword(PASSWORD) } });
    await prisma.$disconnect();

    const visitor = request.agent(app.getHttpServer());
    await visitor.post('/api/auth/login').set(H).send({ email, password: PASSWORD }).expect(200);
    await visitor.post('/api/google/connect').set(H).expect(403);
  });

  it('a recriação noturna apaga o que os visitantes fizeram e refaz os dados fictícios', async () => {
    const { DemoService } = await import('../src/demo/demo.service');
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient();
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: demoEmail } });

    // Bagunça de visitante: dado "real" digitado, perfil trocado, conta travada.
    await prisma.patient.create({ data: { clinicId: owner.clinicId, name: 'Pessoa Real', phone: '11912345678' } });
    await prisma.user.update({ where: { id: owner.id }, data: { docName: 'Bagunça', lockedUntil: new Date(Date.now() + 3_600_000) } });

    await app.get(DemoService).resetAll();
    await app.get(DemoService).resetAll(); // roda de novo sem erro (todo dia)

    const patients = await prisma.patient.findMany({ where: { clinicId: owner.clinicId } });
    expect(patients).toHaveLength(10);
    expect(patients.every((p) => p.phone === null && p.cpf === null)).toBe(true);
    expect(await prisma.user.count({ where: { email: `visitante-${unique}@teste.local` } })).toBe(0);

    const users = await prisma.user.findMany({ where: { clinicId: owner.clinicId } });
    expect(users).toHaveLength(3);
    const refreshed = users.find((u) => u.id === owner.id)!;
    expect(refreshed.docName).toBe('Dra. Helena Duarte');
    expect(refreshed.lockedUntil).toBeNull();
    expect(refreshed.passwordHash).toBe(owner.passwordHash);

    const appointments = await prisma.appointment.count({ where: { clinicId: owner.clinicId } });
    expect(appointments).toBeGreaterThan(40);
    const future = await prisma.appointment.count({ where: { clinicId: owner.clinicId, startsAt: { gt: new Date() } } });
    expect(future).toBeGreaterThan(10);
    expect(await prisma.financialEntry.count({ where: { clinicId: owner.clinicId } })).toBeGreaterThan(10);

    // Prontuário legível pela API (criptografia igual à dos registros reais) e login ainda funciona.
    // A sessão aberta antes da recriação continua valendo (a senha da demo não muda).
    const withRecord = await prisma.clinicalRecord.findFirstOrThrow({ where: { clinicId: owner.clinicId } });
    const records = await demo.get(`/api/patients/${withRecord.patientId}/records`).expect(200);
    expect(records.body[0].content).toContain('Registro fictício');
    await prisma.$disconnect();
  });
});
