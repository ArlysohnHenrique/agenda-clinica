/**
 * Sala do Google Meet por atendimento, de ponta a ponta, com o Google SIMULADO
 * (nenhuma chamada sai para a internet). Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

interface GoogleCall {
  method: string;
  url: string;
  body: string;
}

/** Google de mentira: responde como as APIs reais e registra o que recebeu. */
function createFakeGoogle() {
  const calls: GoogleCall[] = [];
  let eventCounter = 0;
  const state = { refreshTokenValid: true, grantCalendarScope: true };

  const json = (status: number, body: unknown) =>
    new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body instanceof URLSearchParams ? init.body.toString() : String(init?.body ?? '');
    calls.push({ method, url, body });

    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const form = new URLSearchParams(body);
      if (form.get('grant_type') === 'authorization_code') {
        const idPayload = Buffer.from(JSON.stringify({ email: 'dra.teste@gmail.com' })).toString('base64url');
        return json(200, {
          access_token: 'access-1',
          refresh_token: 'refresh-secreto-123',
          scope: state.grantCalendarScope ? `openid email ${CALENDAR_SCOPE}` : 'openid email',
          id_token: `x.${idPayload}.y`,
        });
      }
      return state.refreshTokenValid ? json(200, { access_token: 'access-2' }) : json(400, { error: 'invalid_grant' });
    }
    if (url.startsWith('https://oauth2.googleapis.com/revoke')) return json(200, {});
    if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
      if (method === 'POST') {
        eventCounter += 1;
        return json(200, { id: `evento-${eventCounter}`, hangoutLink: `https://meet.google.com/sala-${eventCounter}` });
      }
      if (method === 'PATCH') return json(200, {});
      if (method === 'DELETE') return json(204, null);
    }
    return json(404, { error: 'not_found' });
  };
  return { calls, state, fetchFn };
}

describe('sala do Google Meet por atendimento (e2e, Google simulado)', () => {
  let app: NestExpressApplication;
  let admin: ReturnType<typeof request.agent>;
  let otherClinic: ReturnType<typeof request.agent>;
  let prisma: PrismaClient;
  const google = createFakeGoogle();
  let patientId: string;
  let professionalId: string;

  /** Cria um atendimento por videochamada daqui a `hours` horas. */
  async function createAppointment(hours: number, videoCall = true): Promise<string> {
    const start = new Date(Date.now() + hours * 3_600_000);
    start.setUTCSeconds(0, 0);
    const res = await admin
      .post('/api/appointments')
      .set(H)
      .send({ patientId, professionalId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 50 * 60_000).toISOString(), videoCall })
      .expect(201);
    return res.body.id as string;
  }

  /** Faz o fluxo de "Conectar conta Google" e devolve o state usado. */
  async function connectGoogle(): Promise<string> {
    const { body } = await admin.post('/api/google/connect').set(H).expect(201);
    const authUrl = new URL(body.url as string);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('scope')).toContain(CALENDAR_SCOPE);
    expect(authUrl.searchParams.get('access_type')).toBe('offline');
    const state = authUrl.searchParams.get('state')!;
    const callback = await request(app.getHttpServer()).get('/api/google/callback').query({ code: 'codigo-do-google', state }).expect(303);
    expect(callback.headers.location).toMatch(/\/configuracoes\?google=conectado$/);
    return state;
  }

  beforeAll(async () => {
    // As credenciais precisam existir antes de o AppModule ler a configuração.
    process.env.GOOGLE_CLIENT_ID = 'cliente-de-teste.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'segredo-de-teste';
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { GoogleService } = await import('../src/google/google.service');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    app.get(GoogleService).fetchFn = google.fetchFn as typeof fetch;
    prisma = new PrismaClient();

    admin = request.agent(app.getHttpServer());
    otherClinic = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Meet', name: 'Dra. Teste', email: `meet-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    professionalId = reg.body.id;
    await otherClinic
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Outra Clínica', name: 'Outro Admin', email: `outra-${unique}@teste.local`, password: PASSWORD })
      .expect(201);

    const patient = await admin.post('/api/patients').set(H).send({ name: 'Maria Clara Souza', phone: '11987654321', consent: true }).expect(201);
    patientId = patient.body.id;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('sem conta Google conectada, avisa o profissional em vez de falhar', async () => {
    const status = await admin.get('/api/google/status').expect(200);
    expect(status.body).toEqual({ configured: true, connected: false, email: null });

    const id = await createAppointment(24);
    const res = await admin.post(`/api/appointments/${id}/meeting`).set(H).expect(400);
    expect(res.body.message).toContain('Conecte sua conta Google');
  });

  it('conecta a conta Google; o retorno do Google é de uso único e o token fica criptografado', async () => {
    const state = await connectGoogle();

    // Reaproveitar o mesmo retorno (ex.: link copiado) não funciona de novo.
    const replay = await request(app.getHttpServer()).get('/api/google/callback').query({ code: 'outro', state }).expect(303);
    expect(replay.headers.location).toMatch(/google=erro$/);

    const status = await admin.get('/api/google/status').expect(200);
    expect(status.body).toEqual({ configured: true, connected: true, email: 'dra.teste@gmail.com' });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: professionalId } });
    expect(user.googleRefreshTokenEnc).toBeTruthy();
    expect(user.googleRefreshTokenEnc).not.toContain('refresh-secreto-123');
    expect(user.googleOAuthStateHash).toBeNull();
  });

  it('cria uma sala exclusiva por atendimento, sem enviar dados do paciente ao Google', async () => {
    const first = await createAppointment(26);
    const second = await createAppointment(28);

    const a = await admin.post(`/api/appointments/${first}/meeting`).set(H).expect(201);
    const b = await admin.post(`/api/appointments/${second}/meeting`).set(H).expect(201);
    expect(a.body.meetingUrl).toMatch(/^https:\/\/meet\.google\.com\//);
    expect(b.body.meetingUrl).toMatch(/^https:\/\/meet\.google\.com\//);
    expect(a.body.meetingUrl).not.toBe(b.body.meetingUrl);

    const createCall = google.calls.find((c) => c.method === 'POST' && c.url.includes('/events'))!;
    expect(createCall.url).toContain('conferenceDataVersion=1');
    const event = JSON.parse(createCall.body);
    expect(event.summary).toBe('Atendimento online · M. C. S.');
    expect(createCall.body).not.toContain('Maria');
    expect(createCall.body).not.toContain('11987654321');
    expect(event.attendees).toBeUndefined();
    expect(event.conferenceData.createRequest.conferenceSolutionKey.type).toBe('hangoutsMeet');

    // Clicar de novo devolve a mesma sala, sem criar outro evento.
    const before = google.calls.length;
    const again = await admin.post(`/api/appointments/${first}/meeting`).set(H).expect(201);
    expect(again.body.meetingUrl).toBe(a.body.meetingUrl);
    expect(google.calls.slice(before).some((c) => c.method === 'POST' && c.url.includes('/events'))).toBe(false);

    // O link aparece na agenda.
    const list = await admin.get(`/api/appointments/by-patient/${patientId}`).expect(200);
    expect(list.body.find((x: { id: string }) => x.id === first).meetingUrl).toBe(a.body.meetingUrl);
  });

  it('remarcar atualiza o evento; cancelar apaga o evento e o link', async () => {
    const id = await createAppointment(30);
    await admin.post(`/api/appointments/${id}/meeting`).set(H).expect(201);
    const { googleEventId } = await prisma.appointment.findUniqueOrThrow({ where: { id } });

    const newStart = new Date(Date.now() + 32 * 3_600_000);
    newStart.setUTCSeconds(0, 0);
    const moved = await admin
      .patch(`/api/appointments/${id}`)
      .set(H)
      .send({ startsAt: newStart.toISOString(), endsAt: new Date(newStart.getTime() + 50 * 60_000).toISOString() })
      .expect(200);
    expect(moved.body.meetingUrl).toBeTruthy();
    const patch = google.calls.filter((c) => c.method === 'PATCH').pop()!;
    expect(patch.url).toContain(`/events/${googleEventId}`);
    expect(JSON.parse(patch.body).start.dateTime).toBe(newStart.toISOString());

    const canceled = await admin.patch(`/api/appointments/${id}`).set(H).send({ status: 'CANCELED' }).expect(200);
    expect(canceled.body.meetingUrl).toBeNull();
    expect(google.calls.some((c) => c.method === 'DELETE' && c.url.includes(`/events/${googleEventId}`))).toBe(true);
    await admin.post(`/api/appointments/${id}/meeting`).set(H).expect(400);
  });

  it('não cria sala para atendimento presencial nem para outra clínica', async () => {
    const presencial = await createAppointment(34, false);
    const res = await admin.post(`/api/appointments/${presencial}/meeting`).set(H).expect(400);
    expect(res.body.message).toContain('videochamada');

    const id = await createAppointment(36);
    await otherClinic.post(`/api/appointments/${id}/meeting`).set(H).expect(404);
  });

  it('se o Google revogar a autorização, pede para conectar de novo', async () => {
    google.state.refreshTokenValid = false;
    const id = await createAppointment(38);
    const res = await admin.post(`/api/appointments/${id}/meeting`).set(H).expect(400);
    expect(res.body.message).toContain('Conecte a conta Google de novo');
    const status = await admin.get('/api/google/status').expect(200);
    expect(status.body.connected).toBe(false);
    google.state.refreshTokenValid = true;
  });

  it('recusa a conexão se a pessoa desmarcar a permissão da agenda', async () => {
    google.state.grantCalendarScope = false;
    const { body } = await admin.post('/api/google/connect').set(H).expect(201);
    const state = new URL(body.url as string).searchParams.get('state')!;
    const callback = await request(app.getHttpServer()).get('/api/google/callback').query({ code: 'x', state }).expect(303);
    expect(callback.headers.location).toMatch(/google=sem-permissao$/);
    google.state.grantCalendarScope = true;
  });

  it('desconectar revoga a autorização no Google e apaga o token', async () => {
    await connectGoogle();
    await admin.delete('/api/google').set(H).expect(204);
    expect(google.calls.some((c) => c.url.startsWith('https://oauth2.googleapis.com/revoke'))).toBe(true);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: professionalId } });
    expect(user.googleRefreshTokenEnc).toBeNull();
  });
});
