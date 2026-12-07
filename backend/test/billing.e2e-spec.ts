/**
 * Assinatura do sistema: preços e taxas definidos no painel, cobrança pelo Mercado Pago da plataforma
 * (simulado), ativação automática do plano pelo aviso, e cadastros de teste fora dos relatórios.
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { BillingService } from '../src/billing/billing.service';
import { currentStep, totpCode } from '../src/platform/totp';
import { PrismaService } from '../src/prisma/prisma.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const ADMIN_EMAIL = `dona-${unique}@teste.local`;
const PLATFORM_TOKEN = 'APP_USR-plataforma-teste';
const LIMITS = { freeMaxPatients: 8, freeDailyPaymentLinks: 4, freeDailyMeetings: 4, proMaxProfessionals: 1, proMaxReceptionists: 1, clinicMaxProfessionals: 10, trialDays: 7 };

interface FakePayment {
  id: number;
  status: string;
  external_reference: string;
  transaction_amount: number;
  transaction_amount_refunded?: number;
  payment_type_id: string;
  fee_details: { amount: number }[];
}

function createFakeMercadoPago() {
  const preferences: Record<string, unknown>[] = [];
  const payments = new Map<string, FakePayment>();
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (new Headers(init?.headers).get('authorization') !== `Bearer ${PLATFORM_TOKEN}`) return json(401, { message: 'invalid access token' });
    if (url === 'https://api.mercadopago.com/checkout/preferences' && init?.method === 'POST') {
      preferences.push(JSON.parse(String(init.body)));
      return json(201, { id: `pref-${preferences.length}`, init_point: 'https://www.mercadopago.com.br/checkout/plataforma' });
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

describe('assinatura e preços (e2e, Mercado Pago simulado)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let owner: ReturnType<typeof request.agent>;
  let clinicAdmin: ReturnType<typeof request.agent>;
  let clinicId: string;
  const mp = createFakeMercadoPago();
  let mpSeq = 900_000 + Math.floor(Math.random() * 99_000);

  const notify = (id: number) => request(app.getHttpServer()).post('/api/public/billing/mercadopago').query({ 'data.id': id, type: 'payment' }).send({}).expect(200);

  beforeAll(async () => {
    process.env.PLATFORM_ADMIN_EMAILS = ADMIN_EMAIL;
    process.env.PLATFORM_MP_ACCESS_TOKEN = PLATFORM_TOKEN;
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    app.get(BillingService).fetchFn = mp.fetchFn as typeof fetch;

    owner = request.agent(app.getHttpServer());
    await owner.post('/api/auth/register').set(H).send({ clinicName: 'Plataforma', name: 'Dona', email: ADMIN_EMAIL, password: PASSWORD }).expect(201);
    const setup = await owner.post('/api/platform/totp/setup').set(H).expect(201);
    await owner.post('/api/platform/totp/enable').set(H).send({ code: totpCode(setup.body.secret, currentStep()) }).expect(200);

    clinicAdmin = request.agent(app.getHttpServer());
    const reg = await clinicAdmin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: `Consultório ${unique}`, name: 'Psi Assinante', email: `assinante-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    clinicId = reg.body.clinic.id;
    // Começa no teste grátis do Profissional; aqui o teste parte do Gratuito.
    await prisma.clinic.update({ where: { id: clinicId }, data: { plan: 'FREE', planExpiresAt: null, trialEndsAt: null } });
  });

  afterAll(async () => {
    // Volta os preços padrão para não afetar outros testes.
    await prisma?.platformPricing.update({
      where: { id: 1 },
      data: { proMonthlyCents: 1990, proAnnualCents: 20000, clinicMonthlyCents: 8990, clinicAnnualCents: 99990, passFees: false, pixFeeBps: 99, cardFeeBps: 498 },
    });
    delete process.env.PLATFORM_ADMIN_EMAILS;
    delete process.env.PLATFORM_MP_ACCESS_TOKEN;
    await app?.close();
  });

  it('preços padrão e mudança pelo painel (com repasse de taxa)', async () => {
    const pricing = await owner.get('/api/platform/pricing').expect(200);
    expect(pricing.body).toMatchObject({ proMonthlyCents: 1990, proAnnualCents: 20000, clinicMonthlyCents: 8990, clinicAnnualCents: 99990, passFees: false });

    await owner.put('/api/platform/pricing').set(H).send({ ...pricing.body, proMonthlyCents: 5, options: undefined }).expect(400);
    const updated = await owner
      .put('/api/platform/pricing')
      .set(H)
      .send({ ...LIMITS, proMonthlyCents: 2490, proAnnualCents: 20000, clinicMonthlyCents: 8990, clinicAnnualCents: 99990, passFees: true, pixFeeBps: 100, cardFeeBps: 500 })
      .expect(200);
    const proMonthly = updated.body.options.find((o: { plan: string; cycle: string }) => o.plan === 'PROFESSIONAL' && o.cycle === 'MONTHLY');
    // 24,90 com 1% e 5% repassados: o valor sobe para a plataforma receber 24,90.
    expect(proMonthly).toEqual({ plan: 'PROFESSIONAL', cycle: 'MONTHLY', baseCents: 2490, pixCents: 2516, cardCents: 2622 });

    // A página de apresentação (sem login) mostra os preços novos e as taxas repassadas.
    const pub = await request(app.getHttpServer()).get('/api/public/billing/pricing').expect(200);
    expect(pub.body).toEqual({
      trialDays: 7,
      fees: { pixFeeBps: 100, cardFeeBps: 500 },
      free: { maxPatients: 8, dailyPaymentLinks: 4, dailyMeetings: 4 },
      professional: { monthlyCents: 2490, annualCents: 20000, maxProfessionals: 1, maxReceptionists: 1 },
      clinic: { monthlyCents: 8990, annualCents: 99990, maxProfessionals: 10 },
    });

    const audit = await owner.get('/api/platform/audit').expect(200);
    expect(audit.body.find((e: { action: string }) => e.action === 'CHANGE_PRICING').detail).toContain('Profissional mensal: 19.90 -> 24.90');
  });

  it('a clínica vê os planos e paga: o aviso ativa o plano por 1 mês', async () => {
    const status = await clinicAdmin.get('/api/billing').expect(200);
    expect(status.body).toMatchObject({ plan: 'FREE', available: true, passFees: true });

    const checkout = await clinicAdmin.post('/api/billing/checkout').set(H).send({ plan: 'PROFESSIONAL', cycle: 'MONTHLY', method: 'PIX' }).expect(200);
    expect(checkout.body.url).toBe('https://www.mercadopago.com.br/checkout/plataforma');
    const pref = mp.preferences.at(-1) as { items: { unit_price: number }[]; external_reference: string; notification_url: string; statement_descriptor: string };
    expect(pref.items[0].unit_price).toBe(25.16);
    expect(pref.notification_url).toContain('/public/billing/mercadopago');
    expect(pref.statement_descriptor).toBe('SENSPSI');

    // Aviso de pagamento ainda pendente: nada muda.
    const pendingId = ++mpSeq;
    mp.payments.set(String(pendingId), { id: pendingId, status: 'pending', external_reference: pref.external_reference, transaction_amount: 25.16, payment_type_id: 'bank_transfer', fee_details: [] });
    await notify(pendingId);
    expect((await clinicAdmin.get('/api/billing').expect(200)).body.plan).toBe('FREE');

    // Valor menor que o cobrado: não ativa.
    const cheapId = ++mpSeq;
    mp.payments.set(String(cheapId), { id: cheapId, status: 'approved', external_reference: pref.external_reference, transaction_amount: 1, payment_type_id: 'bank_transfer', fee_details: [] });
    await notify(cheapId);
    expect((await clinicAdmin.get('/api/billing').expect(200)).body.plan).toBe('FREE');

    const paidId = ++mpSeq;
    mp.payments.set(String(paidId), { id: paidId, status: 'approved', external_reference: pref.external_reference, transaction_amount: 25.16, payment_type_id: 'bank_transfer', fee_details: [{ amount: 0.25 }] });
    await notify(paidId);
    await notify(paidId); // aviso repetido não soma outro mês

    const after = await clinicAdmin.get('/api/billing').expect(200);
    expect(after.body).toMatchObject({ plan: 'PROFESSIONAL', cycle: 'MONTHLY' });
    const days = (new Date(after.body.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(27);
    expect(days).toBeLessThan(32);
    expect(after.body.history).toHaveLength(1);
    expect(after.body.history[0]).toMatchObject({ plan: 'PROFESSIONAL', paidCents: 2516, method: 'PIX' });
  });

  it('renovar antes de vencer soma ao período atual; anual soma 12 meses', async () => {
    const before = new Date((await clinicAdmin.get('/api/billing').expect(200)).body.expiresAt);
    await clinicAdmin.post('/api/billing/checkout').set(H).send({ plan: 'PROFESSIONAL', cycle: 'ANNUAL', method: 'CARD' }).expect(200);
    const pref = mp.preferences.at(-1) as { external_reference: string; items: { unit_price: number }[] };
    const id = ++mpSeq;
    mp.payments.set(String(id), { id, status: 'approved', external_reference: pref.external_reference, transaction_amount: pref.items[0].unit_price, payment_type_id: 'credit_card', fee_details: [] });
    await notify(id);
    const after = new Date((await clinicAdmin.get('/api/billing').expect(200)).body.expiresAt);
    const expected = new Date(before);
    expected.setUTCMonth(expected.getUTCMonth() + 12);
    expect(Math.abs(after.getTime() - expected.getTime())).toBeLessThan(3 * 86_400_000);
  });

  it('só o administrador da clínica assina; a demonstração não', async () => {
    await request(app.getHttpServer()).get('/api/billing').expect(401);
    await clinicAdmin.post('/api/billing/checkout').set(H).send({ plan: 'FREE', cycle: 'MONTHLY', method: 'PIX' }).expect(400);
  });

  it('cadastro marcado como teste sai dos relatórios e volta ao desmarcar', async () => {
    const base = (await owner.get('/api/platform/overview').expect(200)).body;
    await owner.put(`/api/platform/clinics/${clinicId}/test`).set(H).send({ isTest: true }).expect(200);
    const hidden = (await owner.get('/api/platform/overview').expect(200)).body;
    expect(hidden.clinics).toBe(base.clinics - 1);
    expect(hidden.hiddenClinics.test).toBe(base.hiddenClinics.test + 1);
    expect(hidden.subscriptions.total.cents).toBeLessThan(base.subscriptions.total.cents);

    const list = await owner.get('/api/platform/clinics').query({ q: `assinante-${unique}` }).expect(200);
    expect(list.body[0]).toMatchObject({ isTest: true, plan: 'PROFESSIONAL' });

    await owner.put(`/api/platform/clinics/${clinicId}/test`).set(H).send({ isTest: false }).expect(200);
    expect((await owner.get('/api/platform/overview').expect(200)).body.clinics).toBe(base.clinics);
    const audit = await owner.get('/api/platform/audit').expect(200);
    expect(audit.body.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(['MARK_TEST', 'UNMARK_TEST', 'SUBSCRIPTION_PAID']));
  });

  it('reembolso parcial avisa e mantém o plano; total e contestação tiram o período pago', async () => {
    const paid = await prisma.subscriptionCharge.findMany({ where: { clinicId, status: 'PAID' }, orderBy: { paidAt: 'asc' } });
    expect(paid).toHaveLength(2);
    const [monthly, annual] = paid;
    const expiresBefore = new Date((await clinicAdmin.get('/api/billing').expect(200)).body.expiresAt);
    const revenueBefore = (await owner.get('/api/platform/overview').expect(200)).body.subscriptions.total.cents;

    // Parcial: R$ 10 devolvidos do anual, status continua approved. Aviso repetido não duplica.
    const annualMp = mp.payments.get(annual.mpPaymentId!)!;
    annualMp.transaction_amount_refunded = 10;
    await notify(annualMp.id);
    await notify(annualMp.id);
    let status = (await clinicAdmin.get('/api/billing').expect(200)).body;
    expect(status.plan).toBe('PROFESSIONAL');
    expect(new Date(status.expiresAt).getTime()).toBe(expiresBefore.getTime());
    expect(status.history.find((h: { id: string }) => h.id === annual.id)).toMatchObject({ status: 'PAID', refundedCents: 1000, refundKind: 'partial' });
    expect(await prisma.platformAuditLog.count({ where: { action: 'SUBSCRIPTION_PARTIAL_REFUND', target: `Consultório ${unique}` } })).toBe(1);
    // O faturamento do painel desconta o que foi devolvido.
    expect((await owner.get('/api/platform/overview').expect(200)).body.subscriptions.total.cents).toBe(revenueBefore - 1000);

    // Total do anual: sai a duração de 12 meses e sobra o mensal.
    annualMp.status = 'refunded';
    annualMp.transaction_amount_refunded = annualMp.transaction_amount;
    await notify(annualMp.id);
    await notify(annualMp.id); // repetido não tira outro período
    status = (await clinicAdmin.get('/api/billing').expect(200)).body;
    expect(status.plan).toBe('PROFESSIONAL');
    const expected = expiresBefore.getTime() - (annual.periodEnd!.getTime() - annual.periodStart!.getTime());
    expect(new Date(status.expiresAt).getTime()).toBe(expected);
    expect(status.history.find((h: { id: string }) => h.id === annual.id)).toMatchObject({ status: 'REFUNDED', refundKind: 'refunded' });

    // Contestação do mensal: não sobra período, volta ao Gratuito.
    const monthlyMp = mp.payments.get(monthly.mpPaymentId!)!;
    monthlyMp.status = 'charged_back';
    await notify(monthlyMp.id);
    status = (await clinicAdmin.get('/api/billing').expect(200)).body;
    expect(status.plan).toBe('FREE');
    expect(status.history.map((h: { status: string }) => h.status)).toEqual(['REFUNDED', 'REFUNDED']);
    expect(status.history.find((h: { id: string }) => h.id === monthly.id).refundKind).toBe('charged_back');

    const audit = ((await owner.get('/api/platform/audit').expect(200)).body as { action: string; detail: string; target: string }[]).filter(
      (e) => e.target === `Consultório ${unique}`,
    );
    expect(audit.filter((e) => e.action === 'SUBSCRIPTION_REFUNDED')).toHaveLength(1);
    expect(audit.find((e) => e.action === 'SUBSCRIPTION_CHARGEBACK')!.detail).toContain('plano agora: Gratuito');

    // Pagamento devolvido que nunca ativou nada (cobrança pendente): ignorado.
    await clinicAdmin.post('/api/billing/checkout').set(H).send({ plan: 'PROFESSIONAL', cycle: 'MONTHLY', method: 'PIX' }).expect(200);
    const pref = mp.preferences.at(-1) as { external_reference: string };
    const neverId = ++mpSeq;
    mp.payments.set(String(neverId), { id: neverId, status: 'refunded', external_reference: pref.external_reference, transaction_amount: 25.16, payment_type_id: 'bank_transfer', fee_details: [] });
    await notify(neverId);
    expect((await clinicAdmin.get('/api/billing').expect(200)).body.plan).toBe('FREE');
  });
});
