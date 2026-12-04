/**
 * Botão "Conectar com Mercado Pago" (OAuth) com o Mercado Pago SIMULADO (nenhuma chamada sai para a internet).
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const CLIENT_ID = '1234567890123456';
const CLIENT_SECRET = 'segredoDaAplicacaoDeTeste';
const VALID_CODE = 'TG-codigo-valido-241983636';

/** Mercado Pago de mentira: autorização, renovação e as chamadas feitas com a credencial da clínica. */
function createFakeMercadoPago() {
  const tokenRequests: Record<string, string>[] = [];
  const preferenceTokens: string[] = [];
  let generation = 0;
  const validAccess = new Set<string>();
  const validRefresh = new Set<string>();
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const issue = () => {
    generation += 1;
    const access = `APP_USR-acesso-${generation}-${unique}`;
    const refresh = `TG-renovacao-${generation}-${unique}`;
    validAccess.add(access);
    validRefresh.add(refresh);
    return json(200, { access_token: access, token_type: 'bearer', expires_in: 15_552_000, scope: 'offline_access read write', user_id: 241983636, refresh_token: refresh, live_mode: true });
  };

  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url === 'https://api.mercadopago.com/oauth/token' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, string>;
      tokenRequests.push(body);
      if (body.client_id !== CLIENT_ID || body.client_secret !== CLIENT_SECRET) return json(401, { error: 'invalid_client' });
      if (body.grant_type === 'authorization_code') return body.code === VALID_CODE ? issue() : json(400, { error: 'invalid_grant' });
      if (body.grant_type === 'refresh_token') {
        // Renovação troca o refresh_token: o antigo deixa de valer.
        if (!validRefresh.delete(body.refresh_token)) return json(400, { error: 'invalid_grant' });
        return issue();
      }
      return json(400, { error: 'unsupported_grant_type' });
    }
    const auth = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? '';
    if (!validAccess.has(auth)) return json(401, { message: 'invalid access token' });
    if (url === 'https://api.mercadopago.com/users/me') return json(200, { id: 241983636, nickname: 'CLINICAOAUTH' });
    if (url === 'https://api.mercadopago.com/checkout/preferences' && init?.method === 'POST') {
      preferenceTokens.push(auth);
      return json(201, { id: 'pref-1', init_point: 'https://www.mercadopago.com.br/checkout/real' });
    }
    return json(404, { message: 'not found' });
  };
  return { tokenRequests, preferenceTokens, fetchFn, latestAccess: () => `APP_USR-acesso-${generation}-${unique}` };
}

describe('conexão com o Mercado Pago pelo botão (OAuth, e2e, Mercado Pago simulado)', () => {
  let app: NestExpressApplication;
  let admin: ReturnType<typeof request.agent>;
  let prisma: PrismaClient;
  const mp = createFakeMercadoPago();
  let clinicId: string;
  let professionalId: string;
  let renewExpiring: () => Promise<void>;

  const server = () => request(app.getHttpServer());

  /** Clica em "Conectar" e devolve o state da página de autorização. */
  async function startConnect(): Promise<string> {
    const res = await admin.post('/api/mercadopago/connect').set(H).expect(201);
    const url = new URL(res.body.url as string);
    expect(url.origin + url.pathname).toBe('https://auth.mercadopago.com/authorization');
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/mercadopago/callback');
    const state = url.searchParams.get('state');
    expect(state).toBeTruthy();
    return state as string;
  }

  /** Volta do Mercado Pago para o sistema e devolve o resultado mostrado na tela. */
  async function callback(query: Record<string, string>, browser?: ReturnType<typeof request.agent>): Promise<string | null> {
    const res = await (browser ?? admin).get('/api/mercadopago/callback').query(query).expect(303);
    return new URL(res.headers.location as string).searchParams.get('mercadopago');
  }

  beforeAll(async () => {
    // As credenciais precisam existir antes de o AppModule ler a configuração.
    process.env.MERCADOPAGO_CLIENT_ID = CLIENT_ID;
    process.env.MERCADOPAGO_CLIENT_SECRET = CLIENT_SECRET;
    process.env.PUBLIC_API_URL = 'http://localhost:3000/api';
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { PaymentsService } = await import('../src/payments/payments.service');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    const service = app.get(PaymentsService);
    service.fetchFn = mp.fetchFn as typeof fetch;
    renewExpiring = () => service.renewExpiringTokens();
    prisma = new PrismaClient();

    admin = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica OAuth', name: 'Dra. Botão', email: `mp-oauth-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    professionalId = reg.body.id;
    clinicId = (await prisma.user.findUniqueOrThrow({ where: { id: professionalId } })).clinicId;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('com a aplicação configurada no servidor, a tela oferece o botão', async () => {
    const res = await admin.get('/api/clinic/payments').expect(200);
    expect(res.body).toMatchObject({ configured: false, oauthAvailable: true, connectedVia: null });
  });

  it('retorno com state desconhecido não conecta nada', async () => {
    expect(await callback({ code: VALID_CODE, state: 'state-inventado' })).toBe('erro');
    expect(await callback({ code: VALID_CODE })).toBe('erro');
  });

  it('quem desiste na tela do Mercado Pago volta com "cancelado"; o state não vale de novo', async () => {
    const state = await startConnect();
    expect(await callback({ error: 'access_denied', state })).toBe('cancelado');
    expect(await callback({ code: VALID_CODE, state })).toBe('erro');
    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(clinic.mpAccessTokenEnc).toBeNull();
  });

  it('o retorno só vale no navegador que clicou em "Conectar" (link de autorização repassado a outra pessoa não conecta)', async () => {
    const state = await startConnect();
    const otherBrowser = request.agent(app.getHttpServer());
    expect(await callback({ code: VALID_CODE, state }, otherBrowser)).toBe('erro');
    // E o state foi consumido: nem o navegador certo usa de novo.
    expect(await callback({ code: VALID_CODE, state })).toBe('erro');
    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(clinic.mpAccessTokenEnc).toBeNull();
  });

  it('código recusado pelo Mercado Pago não conecta', async () => {
    const state = await startConnect();
    expect(await callback({ code: 'TG-codigo-falso', state })).toBe('erro');
  });

  it('conecta pelo botão: guarda as credenciais criptografadas e mostra a conta', async () => {
    const state = await startConnect();
    // O banco guarda só o hash do state.
    const pending = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(pending.mpOAuthStateHash).not.toBe(state);

    expect(await callback({ code: VALID_CODE, state })).toBe('conectado');

    const exchange = mp.tokenRequests.at(-1);
    expect(exchange).toMatchObject({ grant_type: 'authorization_code', code: VALID_CODE, client_secret: CLIENT_SECRET, redirect_uri: 'http://localhost:3000/api/mercadopago/callback' });

    const res = await admin.get('/api/clinic/payments').expect(200);
    expect(res.body).toMatchObject({ configured: true, connectedVia: 'oauth', accountName: 'CLINICAOAUTH', testMode: false, webhookSecretSet: false });

    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(clinic.mpAccessTokenEnc).not.toContain('APP_USR');
    expect(clinic.mpRefreshTokenEnc).not.toContain('TG-');
    expect(clinic.mpTokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 170 * 86_400_000);
    expect(clinic.mpOAuthStateHash).toBeNull();
  });

  it('credencial vencida é renovada na hora em que o paciente vai pagar', async () => {
    const start = new Date(Date.now() + 24 * 3_600_000);
    start.setUTCSeconds(0, 0);
    const patient = await admin.post('/api/patients').set(H).send({ name: 'João Pagador', phone: '11912345678', consent: true }).expect(201);
    const appointment = await admin
      .post('/api/appointments')
      .set(H)
      .send({ patientId: patient.body.id, professionalId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 50 * 60_000).toISOString(), priceCents: 15000 })
      .expect(201);
    const link = await admin.post(`/api/appointments/${appointment.body.id}/payment-link`).set(H).expect(201);
    const token = (link.body.url as string).split('/pagar/')[1];

    await prisma.clinic.update({ where: { id: clinicId }, data: { mpTokenExpiresAt: new Date(Date.now() - 60_000) } });
    const before = mp.tokenRequests.length;
    await server().post(`/api/public/payments/${token}/checkout`).set(H).send({ method: 'PIX' }).expect(200);

    expect(mp.tokenRequests.length).toBe(before + 1);
    expect(mp.tokenRequests.at(-1)).toMatchObject({ grant_type: 'refresh_token', client_secret: CLIENT_SECRET });
    // A preferência foi criada já com a credencial nova.
    expect(mp.preferenceTokens.at(-1)).toBe(mp.latestAccess());
    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(clinic.mpTokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 170 * 86_400_000);
  });

  it('a rotina diária renova o que vence nos próximos 30 dias e deixa o resto como está', async () => {
    await prisma.clinic.update({ where: { id: clinicId }, data: { mpTokenExpiresAt: new Date(Date.now() + 60 * 86_400_000) } });
    const before = mp.tokenRequests.length;
    await renewExpiring();
    expect(mp.tokenRequests.length).toBe(before);

    await prisma.clinic.update({ where: { id: clinicId }, data: { mpTokenExpiresAt: new Date(Date.now() + 10 * 86_400_000) } });
    await renewExpiring();
    expect(mp.tokenRequests.length).toBe(before + 1);
    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(clinic.mpTokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 170 * 86_400_000);
  });

  it('desconectar apaga as credenciais e a renovação', async () => {
    const res = await admin.delete('/api/clinic/payments').set(H).expect(200);
    expect(res.body).toMatchObject({ configured: false, connectedVia: null });
    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(clinic.mpAccessTokenEnc).toBeNull();
    expect(clinic.mpRefreshTokenEnc).toBeNull();
    expect(clinic.mpTokenExpiresAt).toBeNull();
  });
});
