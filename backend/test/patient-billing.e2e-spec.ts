/**
 * Cobrança do paciente (Fase 2): valor da sessão, mensalidade e pacotes, com o Mercado Pago SIMULADO.
 * Roda contra um PostgreSQL de TESTE, como o payments.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const MP_TOKEN = 'TEST-1234567890123456-120300-abcdefabcdefabcdefabcdefabcdef12-987654321';
const BASE_ID = (Date.now() % 1_000_000_000) + 500_000_000;
const mpId = (n: number) => String(BASE_ID + n);

interface MpPaymentFake {
  id: number;
  status: string;
  external_reference: string | null;
  transaction_amount: number;
  payment_type_id: string;
  fee_details: { amount: number }[];
}

function createFakeMercadoPago() {
  const payments = new Map<string, MpPaymentFake>();
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (new Headers(init?.headers).get('authorization') !== `Bearer ${MP_TOKEN}`) return json(401, { message: 'invalid access token' });
    if (url === 'https://api.mercadopago.com/users/me') return json(200, { id: 99, nickname: 'CLINICATESTE' });
    if (url === 'https://api.mercadopago.com/checkout/preferences')
      return json(201, { id: 'pref', init_point: 'https://mp/real', sandbox_init_point: 'https://mp/teste' });
    const match = url.match(/\/v1\/payments\/(\d+)$/);
    if (match) {
      const payment = payments.get(match[1]);
      return payment ? json(200, payment) : json(404, { message: 'not found' });
    }
    return json(404, { message: 'not found' });
  };
  return { payments, fetchFn };
}

describe('cobrança do paciente: valor da sessão, mensalidade e pacotes (e2e)', () => {
  let app: NestExpressApplication;
  let admin: ReturnType<typeof request.agent>;
  let other: ReturnType<typeof request.agent>;
  let prisma: PrismaClient;
  const mp = createFakeMercadoPago();
  let clinicId: string;
  let professionalId: string;
  let billing: import('../src/patient-billing/patient-billing.service').PatientBillingService;

  const server = () => request(app.getHttpServer());

  async function newPatient(name: string): Promise<string> {
    const res = await admin.post('/api/patients').set(H).send({ name, phone: '11987654321', consent: true }).expect(201);
    return res.body.id as string;
  }

  /** Sessão de 50 min a `hours` horas de agora (sem valor: usa o do paciente). */
  async function book(patientId: string, hours: number, priceCents?: number): Promise<string> {
    const start = new Date(Date.now() + hours * 3_600_000);
    start.setUTCSeconds(0, 0);
    const res = await admin
      .post('/api/appointments')
      .set(H)
      .send({ patientId, professionalId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 50 * 60_000).toISOString(), priceCents })
      .expect(201);
    return res.body.id as string;
  }

  function pay(paymentId: string, n: number, amount: number) {
    mp.payments.set(mpId(n), {
      id: Number(mpId(n)),
      status: 'approved',
      external_reference: paymentId,
      transaction_amount: amount,
      payment_type_id: 'bank_transfer',
      fee_details: [],
    });
    return server()
      .post(`/api/public/payments/mercadopago/${clinicId}`)
      .query({ 'data.id': mpId(n), type: 'payment' })
      .send({})
      .expect(200);
  }

  const tokenOf = (url: string) => url.split('/pagar/')[1];

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { PaymentsService } = await import('../src/payments/payments.service');
    const { PatientBillingService } = await import('../src/patient-billing/patient-billing.service');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    app.get(PaymentsService).fetchFn = mp.fetchFn as typeof fetch;
    billing = app.get(PatientBillingService);
    prisma = new PrismaClient();

    admin = request.agent(app.getHttpServer());
    other = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Cobranças', name: 'Dra. Mensal', email: `cob-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    professionalId = reg.body.id;
    clinicId = (await prisma.user.findUniqueOrThrow({ where: { id: professionalId } })).clinicId;
    await other
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Outra', name: 'Outro Admin', email: `cob-outra-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    await admin.patch('/api/clinic/payments').set(H).send({ accessToken: MP_TOKEN, passFees: false }).expect(200);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('valor da sessão do paciente preenche o agendamento; mensalidade exige o dia; outra clínica não vê', async () => {
    const patientId = await newPatient('Paula Valor');
    await admin.put(`/api/patients/${patientId}/billing`).set(H).send({ sessionPriceCents: 17500 }).expect(200);
    const id = await book(patientId, 30);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id } })).priceCents).toBe(17500);
    // Valor informado no agendamento vale mais.
    const custom = await book(patientId, 40, 9000);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: custom } })).priceCents).toBe(9000);

    const bad = await admin.put(`/api/patients/${patientId}/billing`).set(H).send({ billingMode: 'MONTHLY' }).expect(400);
    expect(bad.body.message).toContain('dia do mês');
    await admin.put(`/api/patients/${patientId}/billing`).set(H).send({ billingMode: 'MONTHLY', billingDay: 29 }).expect(400);
    const ok = await admin.put(`/api/patients/${patientId}/billing`).set(H).send({ billingMode: 'MONTHLY', billingDay: 5 }).expect(200);
    expect(ok.body).toMatchObject({ billingMode: 'MONTHLY', billingDay: 5, sessionPriceCents: 17500, paymentsEnabled: true });
    expect(ok.body.nextMonthly.date).toMatch(/^\d{4}-\d{2}-05$/);

    await other.get(`/api/patients/${patientId}/billing`).expect(404);
  });

  it('mensalidade: junta as sessões do mês, sessão cancelada sai da cobrança e o pagamento dá baixa em cada sessão', async () => {
    const patientId = await newPatient('Marcos Mensal');
    await admin.put(`/api/patients/${patientId}/billing`).set(H).send({ sessionPriceCents: 15000, billingMode: 'MONTHLY', billingDay: 1 }).expect(200);
    const first = await book(patientId, 1);
    const second = await book(patientId, 2);

    const res = await admin.post(`/api/patients/${patientId}/monthly-charge`).set(H).expect(200);
    expect(res.body).toMatchObject({ kind: 'MONTHLY', status: 'PENDING', baseCents: 30000, sessions: 2 });
    expect(res.body.title).toMatch(/^Mensalidade de /);
    expect(res.body.whatsapp).toMatchObject({ sent: false });

    // A sessão está na mensalidade: não gera cobrança avulsa.
    const single = await admin.post(`/api/appointments/${first}/payment-link`).set(H).expect(400);
    expect(single.body.message).toContain('mensalidade');
    const list = await admin.get(`/api/appointments/by-patient/${patientId}`).expect(200);
    expect(list.body.find((a: { id: string }) => a.id === first).paymentItems).toHaveLength(1);

    // Cancelou uma: a página do paciente mostra o valor novo.
    await admin.patch(`/api/appointments/${second}`).set(H).send({ status: 'CANCELED' }).expect(200);
    const token = tokenOf(res.body.url);
    const page = await server().get(`/api/public/payments/${token}`).expect(200);
    expect(page.body).toMatchObject({ kind: 'MONTHLY', pixCents: 15000, status: 'PENDING' });
    expect(page.body.sessions).toHaveLength(1);
    expect(page.body.title).toMatch(/^Mensalidade de /);

    await pay(res.body.id, 1, 150);
    const entries = await prisma.financialEntry.findMany({ where: { patientId, type: 'INCOME' } });
    expect(entries.map((e) => [e.appointmentId, e.amountCents, e.category])).toEqual([[first, 15000, 'Sessão']]);

    // Mesma mensalidade não é criada de novo pela rotina; nada mais a cobrar no botão.
    const again = await admin.post(`/api/patients/${patientId}/monthly-charge`).set(H).expect(400);
    expect(again.body.message).toContain('Nenhuma sessão');
  });

  it('rotina do dia da mensalidade cobra uma vez só', async () => {
    const patientId = await newPatient('Rita Rotina');
    const { zonedParts, zonedToUtc } = await import('../src/common/timezone');
    const now = new Date();
    const today = zonedParts(now, 'America/Sao_Paulo').ymd;
    const noon = zonedToUtc(today, 12 * 60, 'America/Sao_Paulo');
    await admin
      .put(`/api/patients/${patientId}/billing`)
      .set(H)
      .send({ sessionPriceCents: 20000, billingMode: 'MONTHLY', billingDay: Math.min(Number(today.slice(8)), 28) })
      .expect(200);
    // Uma sessão hoje mais cedo (do mês, já aconteceu): entra.
    const start = new Date(noon.getTime() - 2 * 3_600_000);
    await prisma.appointment.create({
      data: { clinicId, patientId, professionalId, startsAt: start, endsAt: new Date(start.getTime() + 50 * 60_000), priceCents: 20000, status: 'COMPLETED' },
    });

    if (Number(today.slice(8)) <= 28) {
      expect(await billing.runMonthlyCharges(noon)).toBeGreaterThanOrEqual(1);
      const charges = await prisma.payment.findMany({ where: { patientId, kind: 'MONTHLY' } });
      expect(charges).toHaveLength(1);
      expect(charges[0].baseCents).toBe(20000);
      await billing.runMonthlyCharges(noon);
      expect(await prisma.payment.count({ where: { patientId, kind: 'MONTHLY' } })).toBe(1);
    }
    // Antes das 9h não cobra ninguém.
    expect(await billing.runMonthlyCharges(zonedToUtc(today, 8 * 60, 'America/Sao_Paulo'))).toBe(0);
  });

  it('pacote: sessões entram em ordem, cancelada devolve a vaga, pago cobre as sessões e renova na última', async () => {
    const patientId = await newPatient('Paulo Pacote');
    await admin.put(`/api/patients/${patientId}/billing`).set(H).send({ sessionPriceCents: 15000 }).expect(200);
    const created = await admin
      .post(`/api/patients/${patientId}/packages`)
      .set(H)
      .send({ professionalId, sessions: 2, priceCents: 28000, sendCharge: true })
      .expect(201);
    expect(created.body.charge).toMatchObject({ kind: 'PACKAGE', baseCents: 28000, status: 'PENDING', sessions: 2 });
    const packageId = created.body.package.id as string;
    expect((await prisma.patient.findUniqueOrThrow({ where: { id: patientId } })).billingMode).toBe('PACKAGE');

    const a = await book(patientId, 24);
    const b = await book(patientId, 48);
    const c = await book(patientId, 72);
    const linked = async () => (await prisma.appointment.findMany({ where: { packageId }, orderBy: { startsAt: 'asc' } })).map((x) => x.id);
    expect(await linked()).toEqual([a, b]);

    const single = await admin.post(`/api/appointments/${a}/payment-link`).set(H).expect(400);
    expect(single.body.message).toContain('pacote');

    // Cancelou a primeira: a terceira passa a usar a vaga.
    await admin.patch(`/api/appointments/${a}`).set(H).send({ status: 'CANCELED' }).expect(200);
    const after = await prisma.appointment.findMany({ where: { packageId, status: { not: 'CANCELED' } }, orderBy: { startsAt: 'asc' } });
    expect(after.map((x) => x.id)).toEqual([b, c]);

    const page = await server()
      .get(`/api/public/payments/${tokenOf(created.body.charge.url)}`)
      .expect(200);
    expect(page.body).toMatchObject({ kind: 'PACKAGE', title: 'Pacote de 2 sessões', pixCents: 28000 });

    await pay(created.body.charge.id, 2, 280);
    expect((await prisma.sessionPackage.findUniqueOrThrow({ where: { id: packageId } })).paidAt).not.toBeNull();
    const income = await prisma.financialEntry.findMany({ where: { patientId, type: 'INCOME' } });
    expect(income.map((e) => [e.amountCents, e.category, e.appointmentId])).toEqual([[28000, 'Pacote de sessões', null]]);

    const overview = await admin.get(`/api/patients/${patientId}/billing`).expect(200);
    expect(overview.body.packages[0]).toMatchObject({ id: packageId, scheduled: 2, used: 0, sessions: 2 });
    expect(overview.body.packages[0].charge.status).toBe('PAID');

    // Ainda não chegou a última sessão: não renova.
    expect(await billing.renewPackages()).toBe(0);
    // As duas sessões do pacote já aconteceram: renova uma vez só, e a nova cobrança fica em aberto.
    const past = new Date(Date.now() - 3_600_000);
    await prisma.appointment.updateMany({
      where: { id: { in: [b, c] } },
      data: { startsAt: past, endsAt: new Date(past.getTime() + 50 * 60_000), status: 'COMPLETED' },
    });
    expect(await billing.renewPackages()).toBe(1);
    expect(await billing.renewPackages()).toBe(0);
    const next = await prisma.sessionPackage.findFirstOrThrow({ where: { patientId, id: { not: packageId } } });
    expect(next).toMatchObject({ sessions: 2, priceCents: 28000, paidAt: null });
    const charge = await prisma.payment.findFirstOrThrow({ where: { packageId: next.id } });
    expect(charge).toMatchObject({ kind: 'PACKAGE', status: 'PENDING', baseCents: 28000 });

    // Pagou em dinheiro: a equipe registra e a baixa é igual à do link.
    const reg = await admin.post(`/api/charges/${charge.id}/register`).set(H).send({ method: 'CASH' }).expect(200);
    expect(reg.body.status).toBe('PAID');
    expect((await prisma.sessionPackage.findUniqueOrThrow({ where: { id: next.id } })).paidAt).not.toBeNull();
    await admin.post(`/api/charges/${charge.id}/register`).set(H).send({ method: 'CASH' }).expect(400);

    const charges = await admin.get('/api/charges').expect(200);
    expect(charges.body.filter((x: { patient: { id: string } }) => x.patient.id === patientId)).toHaveLength(2);
    await other.post(`/api/charges/${charge.id}/register`).set(H).send({ method: 'CASH' }).expect(404);
  });

  it('cancelar o pacote libera as sessões futuras', async () => {
    const patientId = await newPatient('Clara Cancela');
    const created = await admin.post(`/api/patients/${patientId}/packages`).set(H).send({ professionalId, sessions: 4, priceCents: 50000 }).expect(201);
    expect(created.body.charge).toBeNull();
    const a = await book(patientId, 100, 12500);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: a } })).packageId).toBe(created.body.package.id);
    await admin.post(`/api/packages/${created.body.package.id}/cancel`).set(H).expect(204);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: a } })).packageId).toBeNull();
  });

  it('pacote sem link enviado: a equipe registra o pagamento em dinheiro', async () => {
    const patientId = await newPatient('Dora Dinheiro');
    const created = await admin.post(`/api/patients/${patientId}/packages`).set(H).send({ professionalId, sessions: 3, priceCents: 36000 }).expect(201);
    const res = await admin.post(`/api/packages/${created.body.package.id}/register`).set(H).send({ method: 'CASH' }).expect(200);
    expect(res.body).toMatchObject({ kind: 'PACKAGE', status: 'PAID', baseCents: 36000 });
    const income = await prisma.financialEntry.findMany({ where: { patientId, type: 'INCOME' } });
    expect(income.map((e) => [e.amountCents, e.method, e.category])).toEqual([[36000, 'CASH', 'Pacote de sessões']]);
    await admin.post(`/api/packages/${created.body.package.id}/register`).set(H).send({ method: 'CASH' }).expect(400);
  });
});
