/**
 * Aba "Sugestões": a sugestão só aparece para as outras clínicas depois da aprovação no painel;
 * um voto por usuário; quadro sem autor nem clínica; juntar repetidas; demo só olha.
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { currentStep, totpCode } from '../src/platform/totp';
import { hashPassword } from '../src/auth/password';
import { PrismaService } from '../src/prisma/prisma.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const ADMIN_EMAIL = `plat-sug-${unique}@teste.local`;
const DEMO_EMAIL = `demo-sug-${unique}@teste.local`;

type Card = { id: string; title: string; status: string; votes: number; votedByMe: boolean; mine: boolean; author?: unknown; clinic?: unknown };

describe('sugestões (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: ReturnType<typeof request.agent>;
  let ana: ReturnType<typeof request.agent>;
  let bia: ReturnType<typeof request.agent>;
  let demo: ReturnType<typeof request.agent>;
  let first: string;
  let second: string;

  beforeAll(async () => {
    process.env.PLATFORM_ADMIN_EMAILS = ADMIN_EMAIL;
    process.env.DEMO_EMAILS = DEMO_EMAIL;
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const register = async (email: string, clinicName: string) => {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/api/auth/register').set(H).send({ clinicName, name: clinicName, email, password: PASSWORD }).expect(201);
      return agent;
    };
    admin = await register(ADMIN_EMAIL, 'Plataforma');
    ana = await register(`ana-sug-${unique}@teste.local`, `Clínica Ana ${unique}`);
    bia = await register(`bia-sug-${unique}@teste.local`, `Clínica Bia ${unique}`);
    // Cadastro tem limite por hora: a conta demo é criada direto no banco e entra pelo login.
    const demoClinic = await prisma.clinic.create({ data: { name: `Demo ${unique}` } });
    await prisma.user.create({
      data: { clinicId: demoClinic.id, name: 'Demo', email: DEMO_EMAIL, passwordHash: await hashPassword(PASSWORD), role: 'ADMIN', emailVerifiedAt: new Date() },
    });
    demo = request.agent(app.getHttpServer());
    await demo.post('/api/auth/login').set(H).send({ email: DEMO_EMAIL, password: PASSWORD }).expect(200);

    const setup = await admin.post('/api/platform/totp/setup').set(H).expect(201);
    await admin.post('/api/platform/totp/enable').set(H).send({ code: totpCode(setup.body.secret, currentStep()) }).expect(200);
  });

  afterAll(async () => {
    await prisma?.suggestion.deleteMany({ where: { id: { in: [first, second].filter(Boolean) } } });
    await prisma?.clinic.deleteMany({ where: { name: `Demo ${unique}` } });
    delete process.env.PLATFORM_ADMIN_EMAILS;
    delete process.env.DEMO_EMAILS;
    await app?.close();
  });

  const board = async (agent: ReturnType<typeof request.agent>) =>
    (await agent.get('/api/suggestions').expect(200)).body as { board: Card[]; mine: Card[] };

  it('envia: fica aguardando aprovação e só o autor vê', async () => {
    await ana.post('/api/suggestions').set(H).send({ title: 'Curto', description: 'x', category: 'AGENDA' }).expect(400);
    await ana.post('/api/suggestions').set(H).send({ title: 'Aviso de conflito', description: 'Avisar choque de horários', category: 'XYZ' }).expect(400);
    const created = await ana
      .post('/api/suggestions')
      .set(H)
      .send({ title: `  Aviso de conflito ${unique}  `, description: 'Avisar quando dois horários se chocam.', category: 'AGENDA' })
      .expect(201);
    first = created.body.id;
    expect(created.body).toMatchObject({ status: 'PENDING', title: `Aviso de conflito ${unique}`, mine: true, votes: 0 });

    expect((await board(ana)).mine.map((c) => c.id)).toContain(first);
    expect((await board(ana)).board.map((c) => c.id)).not.toContain(first);
    expect((await board(bia)).board.map((c) => c.id)).not.toContain(first);
    await bia.post(`/api/suggestions/${first}/vote`).set(H).expect(404);
  });

  it('demo só olha; painel exige acesso da plataforma', async () => {
    await demo.post('/api/suggestions').set(H).send({ title: 'Ideia da demo', description: 'Uma ideia qualquer aqui.', category: 'OTHER' }).expect(403);
    await ana.get('/api/platform/suggestions').expect(404);
    await ana.put(`/api/platform/suggestions/${first}`).set(H).send({ status: 'OPEN' }).expect(404);
  });

  it('aprovada: aparece para todos sem autor; um voto por usuário', async () => {
    const list = await admin.get('/api/platform/suggestions').expect(200);
    const item = list.body.items.find((i: Card) => i.id === first);
    expect(item.author.email).toBe(`ana-sug-${unique}@teste.local`);
    expect(list.body.pending).toBeGreaterThanOrEqual(1);

    await admin.put(`/api/platform/suggestions/${first}`).set(H).send({ status: 'MERGED' }).expect(400);
    await admin.put(`/api/platform/suggestions/${first}`).set(H).send({ status: 'OPEN', reply: 'Boa ideia!' }).expect(204);

    const seen = (await board(bia)).board.find((c) => c.id === first)!;
    expect(seen).toMatchObject({ status: 'OPEN', mine: false, votedByMe: false, reply: 'Boa ideia!' });
    expect(seen).not.toHaveProperty('author');
    expect(seen).not.toHaveProperty('clinic');

    await demo.post(`/api/suggestions/${first}/vote`).set(H).expect(403);
    expect((await bia.post(`/api/suggestions/${first}/vote`).set(H).expect(200)).body).toEqual({ votes: 1, votedByMe: true });
    expect((await bia.post(`/api/suggestions/${first}/vote`).set(H).expect(200)).body.votes).toBe(1);
    await ana.post(`/api/suggestions/${first}/vote`).set(H).expect(200);
    expect((await bia.delete(`/api/suggestions/${first}/vote`).set(H).expect(200)).body).toEqual({ votes: 1, votedByMe: false });
    await bia.post(`/api/suggestions/${first}/vote`).set(H).expect(200);

    // Publicada não pode mais ser retirada pelo autor
    await ana.delete(`/api/suggestions/${first}`).set(H).expect(400);

    const log = await prisma.platformAuditLog.findFirst({ where: { action: 'SUGGESTION_UPDATED', target: `Aviso de conflito ${unique}` } });
    expect(log?.detail).toContain('de Aguardando aprovação para Sugestões');
  });

  it('juntar repetida: votos vão para a outra sem contar duas vezes', async () => {
    const dup = await bia
      .post('/api/suggestions')
      .set(H)
      .send({ title: `Conflito de horários ${unique}`, description: 'Mesma ideia escrita de outro jeito.', category: 'AGENDA' })
      .expect(201);
    second = dup.body.id;
    await admin.put(`/api/platform/suggestions/${second}`).set(H).send({ status: 'OPEN' }).expect(204);
    await ana.post(`/api/suggestions/${second}/vote`).set(H).expect(200);

    await admin.post(`/api/platform/suggestions/${second}/merge`).set(H).send({ targetId: second }).expect(400);
    await admin.post(`/api/platform/suggestions/${second}/merge`).set(H).send({ targetId: first }).expect(204);
    await admin.post(`/api/platform/suggestions/${second}/merge`).set(H).send({ targetId: first }).expect(409);

    const view = await board(bia);
    expect(view.board.map((c) => c.id)).not.toContain(second);
    expect(view.board.find((c) => c.id === first)!.votes).toBe(2); // Ana e Bia, cada uma uma vez
    const mine = view.mine.find((c) => c.id === second) as Card & { mergedInto: { id: string } };
    expect(mine.status).toBe('MERGED');
    expect(mine.mergedInto.id).toBe(first);
  });

  it('entregue não recebe voto; recusada some do quadro; autor retira pendente', async () => {
    await admin.put(`/api/platform/suggestions/${first}`).set(H).send({ status: 'DONE', eta: 'Dezembro de 2026' }).expect(204);
    await bia.delete(`/api/suggestions/${first}/vote`).set(H).expect(200);
    await bia.post(`/api/suggestions/${first}/vote`).set(H).expect(400);

    const pend = await ana.post('/api/suggestions').set(H).send({ title: `Rascunho ${unique}`, description: 'Vou retirar esta sugestão.', category: 'OTHER' }).expect(201);
    await bia.delete(`/api/suggestions/${pend.body.id}`).set(H).expect(404);
    await ana.delete(`/api/suggestions/${pend.body.id}`).set(H).expect(204);

    const rej = await ana.post('/api/suggestions').set(H).send({ title: `Recusar ${unique}`, description: 'Esta não será aprovada.', category: 'OTHER' }).expect(201);
    await admin.put(`/api/platform/suggestions/${rej.body.id}`).set(H).send({ status: 'REJECTED', reply: 'Fora do escopo' }).expect(204);
    expect((await board(bia)).board.map((c) => c.id)).not.toContain(rej.body.id);
    expect((await board(ana)).mine.find((c) => c.id === rej.body.id)).toMatchObject({ status: 'REJECTED', reply: 'Fora do escopo' });
    await admin.delete(`/api/platform/suggestions/${rej.body.id}`).set(H).expect(204);
    expect(await prisma.platformAuditLog.count({ where: { action: 'SUGGESTION_DELETED', target: `Recusar ${unique}` } })).toBe(1);
  });
});
