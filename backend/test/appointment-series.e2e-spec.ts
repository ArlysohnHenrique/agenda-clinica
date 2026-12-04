/**
 * Marcação com "Repetir" (semanal, quinzenal, mensal) e "Cancelar esta e as próximas".
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { seriesStarts } from '../src/appointments/appointments.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const TZ = 'America/Sao_Paulo';

/** Próxima segunda-feira às 14h (Brasília), daqui a pelo menos uma semana. */
function nextMondayAt14(weeksAhead = 1): Date {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7 * weeksAhead, 17, 0));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

describe('repetição de atendimentos (e2e)', () => {
  let app: NestExpressApplication;
  let admin: ReturnType<typeof request.agent>;
  let professionalId: string;
  let patientId: string;

  const body = (start: Date, extra: Record<string, unknown>) => ({
    patientId,
    professionalId,
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 50 * 60_000).toISOString(),
    priceCents: 20000,
    ...extra,
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    admin = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Série', name: 'Dra. Série', email: `serie-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    professionalId = reg.body.id;
    patientId = (await admin.post('/api/patients').set(H).send({ name: 'Paciente Série', consent: true }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('calcula as datas no fuso da clínica: semanal, quinzenal e mensal (31 vira fim do mês)', () => {
    const first = new Date('2027-01-31T17:00:00.000Z'); // 31/01/2027 14h em Brasília
    expect(seriesStarts(first, 'WEEKLY', 3, TZ).map((d) => d.toISOString())).toEqual([
      '2027-01-31T17:00:00.000Z',
      '2027-02-07T17:00:00.000Z',
      '2027-02-14T17:00:00.000Z',
    ]);
    expect(seriesStarts(first, 'BIWEEKLY', 2, TZ)[1].toISOString()).toBe('2027-02-14T17:00:00.000Z');
    expect(seriesStarts(first, 'MONTHLY', 3, TZ).map((d) => d.toISOString())).toEqual([
      '2027-01-31T17:00:00.000Z',
      '2027-02-28T17:00:00.000Z',
      '2027-03-31T17:00:00.000Z',
    ]);
  });

  it('cria a série semanal ligada pelo mesmo seriesId', async () => {
    const res = await admin.post('/api/appointments/series').set(H).send(body(nextMondayAt14(), { frequency: 'WEEKLY', count: 4 })).expect(201);
    expect(res.body.created).toHaveLength(4);
    expect(res.body.skipped).toEqual([]);
    const ids = new Set(res.body.created.map((a: { seriesId: string }) => a.seriesId));
    expect(ids.size).toBe(1);
    const gaps = res.body.created.slice(1).map((a: { startsAt: string }, i: number) => Date.parse(a.startsAt) - Date.parse(res.body.created[i].startsAt));
    expect(gaps.every((g: number) => g === 7 * 86_400_000)).toBe(true);
  });

  it('com horário ocupado avisa as datas; com "pular" marca só os livres', async () => {
    const start = nextMondayAt14(8);
    // Ocupa a terceira semana.
    await admin.post('/api/appointments').set(H).send(body(new Date(start.getTime() + 14 * 86_400_000), {})).expect(201);

    const conflict = await admin.post('/api/appointments/series').set(H).send(body(start, { frequency: 'WEEKLY', count: 4 })).expect(409);
    expect(conflict.body.message).toContain('às 14:00');

    const ok = await admin.post('/api/appointments/series').set(H).send(body(start, { frequency: 'WEEKLY', count: 4, skipConflicts: true })).expect(201);
    expect(ok.body.created).toHaveLength(3);
    expect(ok.body.skipped).toHaveLength(1);
  });

  it('guarda a forma de pagamento combinada no atendimento e na série', async () => {
    const single = await admin.post('/api/appointments').set(H).send(body(nextMondayAt14(70), { paymentMethod: 'PIX' })).expect(201);
    expect(single.body.paymentMethod).toBe('PIX');
    const changed = await admin.patch(`/api/appointments/${single.body.id}`).set(H).send({ paymentMethod: 'CASH' }).expect(200);
    expect(changed.body.paymentMethod).toBe('CASH');
    await admin.post('/api/appointments').set(H).send(body(nextMondayAt14(71), { paymentMethod: 'BITCOIN' })).expect(400);

    const series = await admin.post('/api/appointments/series').set(H).send(body(nextMondayAt14(80), { frequency: 'WEEKLY', count: 2, paymentMethod: 'CREDIT_CARD' })).expect(201);
    expect(series.body.created.map((a: { paymentMethod: string }) => a.paymentMethod)).toEqual(['CREDIT_CARD', 'CREDIT_CARD']);
  });

  it('valida frequência e quantidade', async () => {
    const start = nextMondayAt14(30);
    await admin.post('/api/appointments/series').set(H).send(body(start, { frequency: 'DAILY', count: 3 })).expect(400);
    await admin.post('/api/appointments/series').set(H).send(body(start, { frequency: 'WEEKLY', count: 1 })).expect(400);
    await admin.post('/api/appointments/series').set(H).send(body(start, { frequency: 'WEEKLY', count: 53 })).expect(400);
    await admin.post('/api/appointments/series').set(H).send(body(start, { frequency: 'MONTHLY', count: 25 })).expect(400);
  });

  it('"Cancelar esta e as próximas" não mexe nas anteriores nem nas já realizadas', async () => {
    const res = await admin.post('/api/appointments/series').set(H).send(body(nextMondayAt14(40), { frequency: 'BIWEEKLY', count: 5 })).expect(201);
    const [a, b, c, d] = res.body.created as { id: string }[];
    await admin.patch(`/api/appointments/${d.id}`).set(H).send({ status: 'COMPLETED' }).expect(200);

    const cancel = await admin.post(`/api/appointments/${c.id}/cancel-following`).set(H).expect(201);
    expect(cancel.body.canceled).toBe(2); // a 3ª e a 5ª (a 4ª já foi realizada)

    const list = await admin.get(`/api/appointments/by-patient/${patientId}`).expect(200);
    const status = (id: string) => list.body.find((x: { id: string }) => x.id === id).status;
    expect([status(a.id), status(b.id), status(c.id), status(d.id)]).toEqual(['SCHEDULED', 'SCHEDULED', 'CANCELED', 'COMPLETED']);

    const single = await admin.post('/api/appointments').set(H).send(body(nextMondayAt14(60), {})).expect(201);
    await admin.post(`/api/appointments/${single.body.id}/cancel-following`).set(H).expect(400);
  });
});
