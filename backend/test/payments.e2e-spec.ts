/**
 * Cobrança por link (PIX ou cartão) com o Mercado Pago SIMULADO (nenhuma chamada sai para a internet).
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import { createHmac } from 'node:crypto';
import request from 'supertest';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const MP_TOKEN = 'TEST-1234567890123456-120300-abcdefabcdefabcdefabcdefabcdef12-987654321';
const WEBHOOK_SECRET = 'segredoDosAvisos1234567890';
// Números de pagamento do Mercado Pago são únicos no banco: muda a cada rodada do teste.
const BASE_ID = Date.now() % 1_000_000_000;
const mpId = (n: number) => String(BASE_ID + n);

interface MpPaymentFake {
  id: number;
  status: string;
  external_reference: string | null;
  transaction_amount: number;
  payment_type_id: string;
  fee_details: { amount: number }[];
}

/** Mercado Pago de mentira: responde como a API real e registra o que recebeu. */
function createFakeMercadoPago() {
  const preferences: Record<string, unknown>[] = [];
  const payments = new Map<string, MpPaymentFake>();
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('authorization');
    if (auth !== `Bearer ${MP_TOKEN}`) return json(401, { message: 'invalid access token' });
    if (url === 'https://api.mercadopago.com/users/me') return json(200, { id: 99, nickname: 'CLINICATESTE' });
    if (url === 'https://api.mercadopago.com/checkout/preferences' && init?.method === 'POST') {
      preferences.push(JSON.parse(String(init.body)));
      return json(201, { id: `pref-${preferences.length}`, init_point: 'https://www.mercadopago.com.br/checkout/real', sandbox_init_point: 'https://sandbox.mercadopago.com.br/checkout/teste' });
    }
    const match = url.match(/^https:\/\/api\.mercadopago\.com\/v1\/payments\/(\d+)$/);
    if (match) {
      const payment = payments.get(match[1]);
      return payment ? json(200, payment) : json(404, { message: 'not found' });
    }
    return json(404, { message: 'not found' });
  };
  return { preferences, payments, fetchFn };
}

describe('cobrança por link com Mercado Pago (e2e, Mercado Pago simulado)', () => {
  let app: NestExpressApplication;
  let admin: ReturnType<typeof request.agent>;
  let otherClinic: ReturnType<typeof request.agent>;
  let prisma: PrismaClient;
  const mp = createFakeMercadoPago();
  let clinicId: string;
  let patientId: string;
  let professionalId: string;
  let appointmentId: string;
  let linkToken: string;

  const server = () => request(app.getHttpServer());

  async function createAppointment(hours: number, priceCents?: number): Promise<string> {
    const start = new Date(Date.now() + hours * 3_600_000);
    start.setUTCSeconds(0, 0);
    const res = await admin
      .post('/api/appointments')
      .set(H)
      .send({ patientId, professionalId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 50 * 60_000).toISOString(), priceCents })
      .expect(201);
    return res.body.id as string;
  }

  /** Aviso do Mercado Pago (sem cookie e sem o cabeçalho anti-CSRF, como o servidor deles manda). */
  function notify(paymentId: string, headers: Record<string, string> = {}) {
    return server().post(`/api/public/payments/mercadopago/${clinicId}`).query({ 'data.id': paymentId, type: 'payment' }).set(headers).send({ action: 'payment.updated', data: { id: paymentId } });
  }

  /** Aviso assinado com a chave secreta da clínica, como o Mercado Pago manda. */
  function signedNotify(paymentId: string, requestId = `req-${paymentId}`) {
    const ts = '1700000000';
    const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`id:${paymentId};request-id:${requestId};ts:${ts};`).digest('hex');
    return notify(paymentId, { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId });
  }

  async function paymentRecord(id = appointmentId) {
    return prisma.payment.findFirstOrThrow({ where: { appointmentId: id }, orderBy: { createdAt: 'desc' } });
  }

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { PaymentsService } = await import('../src/payments/payments.service');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    app.get(PaymentsService).fetchFn = mp.fetchFn as typeof fetch;
    prisma = new PrismaClient();

    admin = request.agent(app.getHttpServer());
    otherClinic = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Pagamentos', name: 'Dra. Teste', email: `pag-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    professionalId = reg.body.id;
    clinicId = (await prisma.user.findUniqueOrThrow({ where: { id: professionalId } })).clinicId;
    await otherClinic
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Outra Clínica', name: 'Outro Admin', email: `pag-outra-${unique}@teste.local`, password: PASSWORD })
      .expect(201);

    const patient = await admin.post('/api/patients').set(H).send({ name: 'Maria Clara Souza', phone: '11987654321', consent: true }).expect(201);
    patientId = patient.body.id;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('sem Mercado Pago configurado, explica onde configurar', async () => {
    const id = await createAppointment(24, 20000);
    const res = await admin.post(`/api/appointments/${id}/payment-link`).set(H).expect(400);
    expect(res.body.message).toContain('Configure o Mercado Pago');
  });

  it('recusa credencial mal formatada ou que o Mercado Pago não reconhece', async () => {
    await admin.patch('/api/clinic/payments').set(H).send({ accessToken: 'qualquer-coisa' }).expect(400);
    const res = await admin.patch('/api/clinic/payments').set(H).send({ accessToken: 'TEST-0000000000000000-000000-ffffffffffffffffffffffffffffffff-000000000' }).expect(400);
    expect(res.body.message).toContain('Access Token inválido');
  });

  it('conecta a conta: o token nunca volta para a tela e fica criptografado no banco', async () => {
    const res = await admin.patch('/api/clinic/payments').set(H).send({ accessToken: MP_TOKEN, webhookSecret: WEBHOOK_SECRET }).expect(200);
    expect(res.body).toEqual({ configured: true, oauthAvailable: false, connectedVia: 'manual', accountName: 'CLINICATESTE', testMode: true, webhookSecretSet: true, passFees: true, pixFeePercent: 0.99, cardFeePercent: 4.98 });
    expect(JSON.stringify(res.body)).not.toContain(MP_TOKEN);

    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(clinic.mpAccessTokenEnc).toBeTruthy();
    expect(clinic.mpAccessTokenEnc).not.toContain(MP_TOKEN);
    expect(clinic.mpWebhookSecretEnc).not.toContain(WEBHOOK_SECRET);
  });

  it('só o administrador vê e muda a configuração; outra clínica não cobra atendimento alheio', async () => {
    appointmentId = await createAppointment(48, 20000);
    await otherClinic.post(`/api/appointments/${appointmentId}/payment-link`).set(H).expect(404);
    const other = await otherClinic.get('/api/clinic/payments').expect(200);
    expect(other.body.configured).toBe(false);
  });

  it('atendimento sem valor não gera cobrança', async () => {
    const id = await createAppointment(72);
    const res = await admin.post(`/api/appointments/${id}/payment-link`).set(H).expect(400);
    expect(res.body.message).toContain('valor');
  });

  it('gera o link com a taxa repassada no PIX e no cartão; o atendimento fica "a receber"', async () => {
    const res = await admin.post(`/api/appointments/${appointmentId}/payment-link`).set(H).expect(201);
    expect(res.body.baseCents).toBe(20000);
    expect(res.body.pixCents).toBe(20200); // 0,99%
    expect(res.body.cardCents).toBe(21049); // 4,98%
    expect(res.body.url).toMatch(/\/pagar\/[A-Za-z0-9_-]{40,}$/);
    linkToken = (res.body.url as string).split('/pagar/')[1];

    // Pedir de novo reaproveita o mesmo link (o que já foi enviado continua valendo).
    const again = await admin.post(`/api/appointments/${appointmentId}/payment-link`).set(H).expect(201);
    expect(again.body.url).toBe(res.body.url);

    const list = await admin.get(`/api/appointments/by-patient/${patientId}`).expect(200);
    expect(list.body.find((a: { id: string }) => a.id === appointmentId).financialEntries).toEqual([]);
  });

  it('a página do paciente mostra só o necessário (sem telefone nem nome completo)', async () => {
    const res = await server().get(`/api/public/payments/${linkToken}`).expect(200);
    expect(res.body).toMatchObject({ clinicName: 'Clínica Pagamentos', professionalName: 'Dra. Teste', patientFirstName: 'Maria', status: 'PENDING', pixCents: 20200, cardCents: 21049 });
    expect(JSON.stringify(res.body)).not.toContain('11987654321');
    expect(JSON.stringify(res.body)).not.toContain('Souza');
    await server().get('/api/public/payments/token-que-nao-existe-123456').expect(404);
  });

  it('PIX abre o Mercado Pago só com PIX e pelo valor do PIX; cartão, só com cartão', async () => {
    const pix = await server().post(`/api/public/payments/${linkToken}/checkout`).set(H).send({ method: 'PIX' }).expect(200);
    expect(pix.body.url).toBe('https://sandbox.mercadopago.com.br/checkout/teste'); // credencial de teste → sandbox
    const pref = mp.preferences.at(-1) as { items: { unit_price: number }[]; payment_methods: { excluded_payment_types: { id: string }[] }; external_reference: string; notification_url: string };
    expect(pref.items[0].unit_price).toBe(202);
    expect(pref.payment_methods.excluded_payment_types.map((t) => t.id)).toContain('credit_card');
    expect(pref.external_reference).toBe((await paymentRecord()).id);
    expect(pref.notification_url).toContain(`/public/payments/mercadopago/${clinicId}`);

    await server().post(`/api/public/payments/${linkToken}/checkout`).set(H).send({ method: 'CARD' }).expect(200);
    const card = mp.preferences.at(-1) as { items: { unit_price: number }[]; payment_methods: { excluded_payment_types: { id: string }[] } };
    expect(card.items[0].unit_price).toBe(210.49);
    expect(card.payment_methods.excluded_payment_types.map((t) => t.id)).toContain('bank_transfer');
  });

  it('aviso com assinatura errada ou sem assinatura é recusado; pagamento ainda não aprovado não dá baixa', async () => {
    const payment = await paymentRecord();
    mp.payments.set(mpId(1), { id: Number(mpId(1)), status: 'pending', external_reference: payment.id, transaction_amount: 202, payment_type_id: 'bank_transfer', fee_details: [] });
    await notify(mpId(1), { 'x-signature': 'ts=1,v1=assinaturafalsa', 'x-request-id': 'req-1' }).expect(401);
    await notify(mpId(1)).expect(401);
    await signedNotify(mpId(1)).expect(200);
    expect((await paymentRecord()).status).toBe('PENDING');
  });

  it('valor pago menor que o cobrado não dá baixa', async () => {
    const payment = await paymentRecord();
    mp.payments.set(mpId(2), { id: Number(mpId(2)), status: 'approved', external_reference: payment.id, transaction_amount: 1, payment_type_id: 'bank_transfer', fee_details: [] });
    await signedNotify(mpId(2)).expect(200);
    expect((await paymentRecord()).status).toBe('PENDING');
  });

  it('pagamento aprovado: lança no financeiro (receita e taxa) e o atendimento passa a "pago"; aviso repetido não duplica', async () => {
    const payment = await paymentRecord();
    mp.payments.set(mpId(3), { id: Number(mpId(3)), status: 'approved', external_reference: payment.id, transaction_amount: 202, payment_type_id: 'bank_transfer', fee_details: [{ amount: 2 }] });
    const ts = '1700000000';
    const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`id:${mpId(3)};request-id:req-2;ts:${ts};`).digest('hex');
    await notify(mpId(3), { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': 'req-2' }).expect(200);
    await signedNotify(mpId(3), 'req-3').expect(200); // o Mercado Pago pode repetir o aviso

    const paid = await paymentRecord();
    expect(paid).toMatchObject({ status: 'PAID', method: 'PIX', paidCents: 20200, feeCents: 200, mpPaymentId: mpId(3) });

    const entries = await prisma.financialEntry.findMany({ where: { appointmentId }, orderBy: { type: 'asc' } });
    expect(entries.map((e) => [e.type, e.amountCents, e.method, e.category])).toEqual([
      ['INCOME', 20200, 'PIX', 'Consulta'],
      ['EXPENSE', 200, 'OTHER', 'Taxas de pagamento'],
    ]);
    expect(entries[0].patientId).toBe(patientId);

    const list = await admin.get(`/api/appointments/by-patient/${patientId}`).expect(200);
    expect(list.body.find((a: { id: string }) => a.id === appointmentId).financialEntries).toHaveLength(1);

    const page = await server().get(`/api/public/payments/${linkToken}`).expect(200);
    expect(page.body.status).toBe('PAID');
    await server().post(`/api/public/payments/${linkToken}/checkout`).set(H).send({ method: 'PIX' }).expect(400);
    const again = await admin.post(`/api/appointments/${appointmentId}/payment-link`).set(H).expect(400);
    expect(again.body.message).toContain('já está pago');
  });

  it('aviso apontando para cobrança de outra clínica é ignorado', async () => {
    const otherAppointment = await createAppointment(96, 15000);
    await admin.post(`/api/appointments/${otherAppointment}/payment-link`).set(H).expect(201);
    const payment = await paymentRecord(otherAppointment);
    mp.payments.set(mpId(4), { id: Number(mpId(4)), status: 'approved', external_reference: payment.id, transaction_amount: 151.5, payment_type_id: 'bank_transfer', fee_details: [] });
    // Mesmo pagamento avisado na URL de outra clínica: não encontra a cobrança lá.
    const other = await prisma.user.findFirstOrThrow({ where: { email: `pag-outra-${unique}@teste.local` } });
    await server().post(`/api/public/payments/mercadopago/${other.clinicId}`).query({ 'data.id': mpId(4), type: 'payment' }).send({}).expect(200);
    expect((await paymentRecord(otherAppointment)).status).toBe('PENDING');
  });
});
