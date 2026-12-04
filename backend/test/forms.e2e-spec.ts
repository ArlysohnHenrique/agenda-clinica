/**
 * Formulários do paciente (Fase 3): anamnese, PHQ-9 e GAD-7 respondidos pelo link e gravados no prontuário.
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

const fill = (n: number, value: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`q${i + 1}`, value]));

describe('formulários do paciente (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let admin: ReturnType<typeof request.agent>;
  let professional: ReturnType<typeof request.agent>;
  let receptionist: ReturnType<typeof request.agent>;
  let other: ReturnType<typeof request.agent>;
  let patientId: string;

  const server = () => request(app.getHttpServer());
  const tokenOf = (url: string) => url.split('/formulario/')[1];

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = new PrismaClient();

    admin = request.agent(app.getHttpServer());
    professional = request.agent(app.getHttpServer());
    receptionist = request.agent(app.getHttpServer());
    other = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Formulários', name: 'Dra. Forms', email: `forms-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    await prisma.clinic.update({ where: { id: reg.body.clinic.id }, data: { plan: 'CLINIC', planExpiresAt: null } });
    for (const [role, agent] of [
      ['PROFESSIONAL', professional],
      ['RECEPTIONIST', receptionist],
    ] as const) {
      const email = `forms-${role.toLowerCase()}-${unique}@teste.local`;
      await admin.post('/api/users').set(H).send({ name: `Pessoa ${role}`, email, role, password: PASSWORD }).expect(201);
      await agent.post('/api/auth/login').set(H).send({ email, password: PASSWORD }).expect(200);
    }
    await other
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Outra', name: 'Outro Admin', email: `forms-outra-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    const patient = await admin.post('/api/patients').set(H).send({ name: 'Rita Formulário', phone: '11987654321', consent: true }).expect(201);
    patientId = patient.body.id;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('PHQ-9: paciente responde pelo link, pontuação calculada e registro criptografado no prontuário de quem enviou', async () => {
    const created = await professional.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'PHQ9' }).expect(201);
    expect(created.body).toMatchObject({ kind: 'PHQ9', title: 'Questionário PHQ-9', status: 'PENDING', result: null });
    const token = tokenOf(created.body.url);

    const page = await server().get(`/api/public/forms/${token}`).expect(200);
    expect(page.body).toMatchObject({ clinicName: 'Clínica Formulários', patientFirstName: 'Rita', status: 'PENDING', kind: 'PHQ9' });
    expect(page.body.questions).toHaveLength(10);
    expect(page.body).not.toHaveProperty('patientId');

    // Falta resposta obrigatória e opção inválida.
    expect((await server().post(`/api/public/forms/${token}`).set(H).send({ answers: fill(8, 1) }).expect(400)).body.message).toMatch(/^Responda:/);
    await server().post(`/api/public/forms/${token}`).set(H).send({ answers: { ...fill(9, 1), q1: 7 } }).expect(400);

    const answered = await server()
      .post(`/api/public/forms/${token}`)
      .set(H)
      .send({ answers: { ...fill(8, 2), q9: 1, dificuldade: 2 } })
      .expect(200);
    expect(answered.body).toEqual({ risk: true });

    // Uma resposta só.
    await server().post(`/api/public/forms/${token}`).set(H).send({ answers: fill(9, 0) }).expect(400);
    expect((await server().get(`/api/public/forms/${token}`).expect(200)).body).toMatchObject({ status: 'ANSWERED', questions: [] });

    const list = await professional.get(`/api/patients/${patientId}/forms`).expect(200);
    expect(list.body[0]).toMatchObject({ status: 'ANSWERED', url: null, result: { score: 17, maxScore: 27, severity: 'Moderadamente grave', risk: true } });

    const records = await professional.get(`/api/patients/${patientId}/records`).expect(200);
    expect(records.body).toHaveLength(1);
    expect(records.body[0].kind).toBe('ASSESSMENT');
    expect(records.body[0].content).toContain('Pontuação: 17 de 27 (Moderadamente grave).');
    expect(records.body[0].content).toContain('ATENÇÃO');

    const stored = await prisma.clinicalRecord.findUniqueOrThrow({ where: { id: records.body[0].id } });
    expect(stored.contentEnc).not.toContain('Pontuação');
    const form = await prisma.formRequest.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(form.recordId).toBe(stored.id);
    expect(form.resultEnc).not.toContain('Moderadamente');
  });

  it('só quem enviou vê o formulário: nem o administrador, nem a recepção, nem outra clínica', async () => {
    const created = await professional.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'GAD7' }).expect(201);
    expect((await admin.get(`/api/patients/${patientId}/forms`).expect(200)).body).toHaveLength(0);
    await admin.post(`/api/forms/${created.body.id}/cancel`).set(H).expect(404);
    await receptionist.get(`/api/patients/${patientId}/forms`).expect(403);
    await receptionist.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'GAD7' }).expect(403);
    await other.get(`/api/patients/${patientId}/forms`).expect(404);
    await other.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'GAD7' }).expect(404);
    await professional.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'OUTRO' }).expect(400);

    // A resposta vai para o prontuário do profissional, não do administrador.
    await server().post(`/api/public/forms/${tokenOf(created.body.url)}`).set(H).send({ answers: fill(7, 0) }).expect(200);
    expect((await admin.get(`/api/patients/${patientId}/records`).expect(200)).body).toHaveLength(0);
    const mine = await professional.get(`/api/patients/${patientId}/forms`).expect(200);
    expect(mine.body.find((f: { id: string }) => f.id === created.body.id).result).toEqual({ score: 0, maxScore: 21, severity: 'Mínima', risk: false });
  });

  it('anamnese: só o motivo é obrigatório; vira registro de anamnese', async () => {
    const created = await admin.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'ANAMNESIS' }).expect(201);
    const token = tokenOf(created.body.url);
    await server().post(`/api/public/forms/${token}`).set(H).send({ answers: {} }).expect(400);
    const res = await server()
      .post(`/api/public/forms/${token}`)
      .set(H)
      .send({ answers: { motivo: 'Ansiedade antes das provas', sono: 'Durmo pouco' } })
      .expect(200);
    expect(res.body).toEqual({ risk: false });
    const records = await admin.get(`/api/patients/${patientId}/records`).expect(200);
    expect(records.body[0]).toMatchObject({ kind: 'ANAMNESIS' });
    expect(records.body[0].content).toContain('Ansiedade antes das provas');
    expect((await admin.get(`/api/patients/${patientId}/forms`).expect(200)).body[0].result).toEqual({ score: null, maxScore: null, severity: null, risk: false });
  });

  it('link cancelado ou vencido não aceita resposta; token inválido dá 404', async () => {
    const canceled = await professional.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'GAD7' }).expect(201);
    await professional.post(`/api/forms/${canceled.body.id}/cancel`).set(H).expect(204);
    await professional.post(`/api/forms/${canceled.body.id}/cancel`).set(H).expect(400);
    await professional.post(`/api/forms/${canceled.body.id}/resend`).set(H).expect(400);
    const canceledToken = tokenOf(canceled.body.url);
    expect((await server().get(`/api/public/forms/${canceledToken}`).expect(200)).body).toMatchObject({ status: 'EXPIRED', questions: [] });
    await server().post(`/api/public/forms/${canceledToken}`).set(H).send({ answers: fill(7, 0) }).expect(410);

    const old = await professional.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'PHQ9' }).expect(201);
    await prisma.formRequest.update({ where: { id: old.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await server().post(`/api/public/forms/${tokenOf(old.body.url)}`).set(H).send({ answers: fill(9, 0) }).expect(410);
    const list = await professional.get(`/api/patients/${patientId}/forms`).expect(200);
    expect(list.body.find((f: { id: string }) => f.id === old.body.id)).toMatchObject({ status: 'EXPIRED', url: null });

    await server().get('/api/public/forms/naoexiste-naoexiste-naoexiste').expect(404);
    await server().get('/api/public/forms/curto').expect(404);
  });

  it('enviar pelo WhatsApp com o sistema desligado devolve o motivo, e o link continua valendo', async () => {
    const res = await professional.post(`/api/patients/${patientId}/forms`).set(H).send({ kind: 'GAD7', sendWhatsApp: true }).expect(201);
    expect(res.body.whatsapp).toMatchObject({ sent: false });
    expect(typeof res.body.whatsapp.reason).toBe('string');
    expect(res.body.url).toContain('/formulario/');
  });
});
