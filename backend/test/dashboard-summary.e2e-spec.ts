/**
 * Números da tela Início: hoje, um mês ou desde sempre (atendimentos, confirmados, atendidos, cancelados, remarcados, pacientes).
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
// Meses fixos bem no futuro, para não esbarrar em outros testes.
const MARCH = { from: '2030-03-01T03:00:00.000Z', to: '2030-04-01T03:00:00.000Z' };
const APRIL = { from: '2030-04-01T03:00:00.000Z', to: '2030-05-01T03:00:00.000Z' };

describe('resumo da tela Início (e2e)', () => {
  let app: NestExpressApplication;
  let admin: ReturnType<typeof request.agent>;
  let professionalId: string;

  async function book(patientId: string, startsAt: string): Promise<string> {
    const start = new Date(startsAt);
    const res = await admin
      .post('/api/appointments')
      .set(H)
      .send({ patientId, professionalId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 50 * 60_000).toISOString() })
      .expect(201);
    return res.body.id as string;
  }
  const patch = (id: string, body: Record<string, unknown>) => admin.patch(`/api/appointments/${id}`).set(H).send(body).expect(200);
  const summary = (query: Record<string, string> = {}) => admin.get('/api/appointments/summary').query(query).expect(200);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    admin = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Resumo', name: 'Dra. Resumo', email: `resumo-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    professionalId = reg.body.id;
    const ana = (await admin.post('/api/patients').set(H).send({ name: 'Ana Resumo', consent: true }).expect(201)).body.id;
    const bia = (await admin.post('/api/patients').set(H).send({ name: 'Bia Resumo', consent: true }).expect(201)).body.id;

    // Março: um confirmado, um remarcado (continua marcado) e um cancelado. Abril: um já atendido.
    await patch(await book(ana, '2030-03-04T17:00:00.000Z'), { status: 'CONFIRMED' });
    await patch(await book(ana, '2030-03-05T17:00:00.000Z'), { startsAt: '2030-03-06T17:00:00.000Z', endsAt: '2030-03-06T17:50:00.000Z' });
    await patch(await book(bia, '2030-03-07T17:00:00.000Z'), { status: 'CANCELED' });
    await patch(await book(bia, '2030-04-02T17:00:00.000Z'), { status: 'COMPLETED' });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('conta os números do mês escolhido', async () => {
    // Bia só tem o cancelado em março: não conta como paciente do mês.
    expect((await summary(MARCH)).body).toEqual({ appointments: 2, confirmed: 1, completed: 0, canceled: 1, rescheduled: 1, patients: 1 });
    expect((await summary(APRIL)).body).toEqual({ appointments: 1, confirmed: 0, completed: 1, canceled: 0, rescheduled: 0, patients: 1 });
  });

  it('sem período, conta desde sempre (e os pacientes ativos do cadastro)', async () => {
    expect((await summary()).body).toEqual({ appointments: 3, confirmed: 1, completed: 1, canceled: 1, rescheduled: 1, patients: 2 });
  });

  it('mudar só o status não conta como remarcação; período pela metade é recusado', async () => {
    expect((await summary(APRIL)).body.rescheduled).toBe(0);
    await admin.get('/api/appointments/summary').query({ from: MARCH.from }).expect(400);
  });
});
