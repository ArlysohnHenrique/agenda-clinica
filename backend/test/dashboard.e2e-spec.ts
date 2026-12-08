/**
 * Cartões do Painel: "Acontecendo agora" e o gráfico do recebido no mês.
 * Roda contra um PostgreSQL de TESTE, como os outros e2e.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
/** Hoje (aaaa-mm-dd) no fuso de São Paulo. */
const todaySp = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

describe('Painel: acontecendo agora e recebido no mês (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let admin: ReturnType<typeof request.agent>;
  let pro: ReturnType<typeof request.agent>;
  let recep: ReturnType<typeof request.agent>;
  let adminId: string;
  let patientId: string;

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = new PrismaClient();

    admin = request.agent(app.getHttpServer());
    pro = request.agent(app.getHttpServer());
    recep = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Painel', name: 'Dra. Painel', email: `painel-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    adminId = reg.body.id;
    await prisma.clinic.update({ where: { id: reg.body.clinic.id }, data: { plan: 'CLINIC', planExpiresAt: null } });
    for (const [agent, role] of [
      [pro, 'PROFESSIONAL'],
      [recep, 'RECEPTIONIST'],
    ] as const) {
      const email = `painel-${role.toLowerCase()}-${unique}@teste.local`;
      await admin.post('/api/users').set(H).send({ name: `Pessoa ${role}`, email, role, password: PASSWORD }).expect(201);
      await agent.post('/api/auth/login').set(H).send({ email, password: PASSWORD }).expect(200);
    }

    // Paciente que faz aniversário hoje (nasceu há 30 anos).
    const birth = `${Number(todaySp().slice(0, 4)) - 30}${todaySp().slice(4)}`;
    const res = await admin.post('/api/patients').set(H).send({ name: 'Aniversariante Teste', phone: '11987654321', birthDate: birth, consent: true }).expect(201);
    patientId = res.body.id;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('mostra o questionário respondido só para quem enviou, e o aniversário para todos', async () => {
    const form = await admin.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'GAD7', sendWhatsApp: false }).expect(201);
    const token = (form.body.url as string).split('/formulario/')[1];
    const def = (await request(app.getHttpServer()).get(`/api/public/forms/${token}`).expect(200)).body as { questions: { id: string }[] };
    const answers = Object.fromEntries(def.questions.map((q) => [q.id, 0]));
    await request(app.getHttpServer()).post(`/api/public/forms/${token}`).set(H).send({ answers }).expect(200);

    const mine = (await admin.get('/api/dashboard/activity').expect(200)).body as { kind: string; when?: string; patientName: string; title?: string }[];
    expect(mine[0]).toMatchObject({ kind: 'BIRTHDAY', when: 'TODAY', patientName: 'Aniversariante Teste' });
    expect(mine.some((i) => i.kind === 'FORM_ANSWERED' && i.title === 'Questionário GAD-7')).toBe(true);

    for (const agent of [pro, recep]) {
      const items = (await agent.get('/api/dashboard/activity').expect(200)).body as { kind: string }[];
      expect(items.some((i) => i.kind === 'FORM_ANSWERED')).toBe(false);
      expect(items.some((i) => i.kind === 'BIRTHDAY')).toBe(true);
    }
  });

  it('recebido no mês: só administrador e recepção; atendimento pago sai do "a receber"', async () => {
    await pro.get('/api/dashboard/finance').expect(403);
    await pro.get('/api/dashboard/money').expect(403);
    // Período "hoje" do Painel, no fuso de São Paulo.
    const dayFrom = new Date(`${todaySp()}T00:00:00-03:00`);
    const day = { from: dayFrom.toISOString(), to: new Date(dayFrom.getTime() + 86_400_000).toISOString() };
    type Money = { receivedCents: number; toReceiveCents: number };
    const dayBefore = (await recep.get('/api/dashboard/money').query(day).expect(200)).body as Money;
    const allBefore = (await recep.get('/api/dashboard/money').expect(200)).body as Money;
    await recep.get('/api/dashboard/money').query({ from: 'ontem' }).expect(400);

    const before = (await recep.get('/api/dashboard/finance').expect(200)).body as { months: { month: string; incomeCents: number }[]; receivedCents: number; toReceiveCents: number };
    expect(before.months).toHaveLength(6);
    expect(before.months[5].month).toBe(todaySp().slice(0, 7));

    const start = new Date();
    start.setUTCSeconds(0, 0);
    const appt = await admin
      .post('/api/appointments')
      .set(H)
      .send({ patientId, professionalId: adminId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 50 * 60_000).toISOString(), priceCents: 18000 })
      .expect(201);
    const open = (await admin.get('/api/dashboard/finance').expect(200)).body as typeof before;
    expect(open.toReceiveCents).toBe(before.toReceiveCents + 18000);
    expect((await admin.get('/api/dashboard/money').query(day).expect(200)).body).toEqual({ ...dayBefore, toReceiveCents: dayBefore.toReceiveCents + 18000 });

    await admin
      .post('/api/finance/entries')
      .set(H)
      .send({ type: 'INCOME', amountCents: 18000, method: 'PIX', category: 'Atendimento', date: todaySp(), appointmentId: appt.body.id })
      .expect(201);
    const paid = (await admin.get('/api/dashboard/finance').expect(200)).body as typeof before;
    expect(paid.toReceiveCents).toBe(before.toReceiveCents);
    expect(paid.receivedCents).toBe(before.receivedCents + 18000);
    expect(paid.months[5].incomeCents).toBe(paid.receivedCents);
    // Pago: sai do "a receber" e entra no "recebido" de hoje e do total (o total do dia continua o mesmo).
    expect((await admin.get('/api/dashboard/money').query(day).expect(200)).body).toEqual({ receivedCents: dayBefore.receivedCents + 18000, toReceiveCents: dayBefore.toReceiveCents });
    expect((await admin.get('/api/dashboard/money').expect(200)).body).toEqual({ receivedCents: allBefore.receivedCents + 18000, toReceiveCents: allBefore.toReceiveCents });
  });
});
