/**
 * Backup diário no Google Drive (painel da plataforma). O Google é simulado: nada sai do servidor.
 * Roda contra um PostgreSQL de TESTE, como o platform.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { openBackup } from '../src/platform/backup-format';
import { currentStep, totpCode } from '../src/platform/totp';
import type { EmailMessage } from '../src/email/email.service';
import type { CloudBackupService as CloudBackupServiceType } from '../src/platform/cloud-backup.service';
import { PrismaService } from '../src/prisma/prisma.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const BACKUP_PASSWORD = 'senha dos backups automaticos';
const ADMIN_EMAIL = `drive-${unique}@teste.local`;
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | Uint8Array;
}

/** Google simulado: token, pasta, envio em duas etapas, lista e lixeira. */
function fakeGoogle() {
  const calls: Call[] = [];
  const state = { refreshValid: true, grantDrive: true, existingFiles: 31, uploaded: null as Buffer | null };
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const raw = init?.body;
    const body = raw instanceof Uint8Array ? raw : raw instanceof URLSearchParams ? raw.toString() : String(raw ?? '');
    calls.push({ method, url, headers: (init?.headers ?? {}) as Record<string, string>, body });

    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const form = new URLSearchParams(body as string);
      if (form.get('grant_type') === 'authorization_code') {
        const idPayload = Buffer.from(JSON.stringify({ email: 'backups@gmail.com' })).toString('base64url');
        return json(200, {
          access_token: 'access-1',
          refresh_token: 'refresh-drive-secreto',
          scope: state.grantDrive ? `openid email ${DRIVE_SCOPE}` : 'openid email',
          id_token: `x.${idPayload}.y`,
        });
      }
      return state.refreshValid ? json(200, { access_token: 'access-2' }) : json(400, { error: 'invalid_grant' });
    }
    if (url.startsWith('https://oauth2.googleapis.com/revoke')) return json(200, {});
    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files?upload_id=')) return json(200, {});
    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
      return new Response(null, { status: 200, headers: { Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=abc' } });
    }
    if (url === 'https://www.googleapis.com/drive/v3/files?fields=id' && method === 'POST') return json(200, { id: 'pasta-1' });
    if (url.startsWith('https://www.googleapis.com/drive/v3/files?')) {
      // Lista: os existentes (mais antigos) + o recém-enviado, do mais novo para o mais antigo.
      const files = Array.from({ length: state.existingFiles }, (_, i) => ({
        id: `antigo-${i}`,
        name: `senspsi-backup-202611${String(30 - i).padStart(2, '0')}-0400.spbk`,
        size: '1000',
        createdTime: `2026-11-${String(30 - i).padStart(2, '0')}T07:00:00Z`,
      }));
      return json(200, { files: [{ id: 'novo', name: 'senspsi-backup-novo.spbk', size: '2000', createdTime: '2026-12-07T07:00:00Z' }, ...files] });
    }
    if (url.startsWith('https://www.googleapis.com/drive/v3/files/pasta-1')) return json(200, { id: 'pasta-1', trashed: false });
    if (url.startsWith('https://www.googleapis.com/drive/v3/files/') && method === 'PATCH') return json(200, {});
    return json(404, { error: 'not_found' });
  };

  return { calls, state, fetchFn };
}

describe('backup diário no Google Drive (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: ReturnType<typeof request.agent>;
  let secret: string;
  let cloud: CloudBackupServiceType;
  let sent: EmailMessage[];
  const google = fakeGoogle();

  const freshCode = async () => {
    await prisma.user.update({ where: { email: ADMIN_EMAIL }, data: { totpLastStep: null } });
    return totpCode(secret, currentStep());
  };

  /** Fluxo completo de "Conectar Google Drive": devolve o state usado. */
  const connect = async (expected: string) => {
    const res = await admin.post('/api/platform/drive/connect').set(H).send({ code: await freshCode(), password: BACKUP_PASSWORD }).expect(200);
    const authUrl = new URL(res.body.url as string);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('scope')).toBe(`openid email ${DRIVE_SCOPE}`);
    expect(authUrl.searchParams.get('access_type')).toBe('offline');
    const state = authUrl.searchParams.get('state')!;
    expect(state.startsWith('drive_')).toBe(true);
    const callback = await admin.get('/api/google/callback').query({ code: 'codigo', state }).expect(303);
    expect(callback.headers.location).toMatch(new RegExp(`/plataforma\\?drive=${expected}$`));
    return state;
  };

  beforeAll(async () => {
    process.env.PLATFORM_ADMIN_EMAILS = ADMIN_EMAIL;
    process.env.GOOGLE_CLIENT_ID = 'cliente-de-teste.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'segredo-de-teste';
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { EmailService } = await import('../src/email/email.service');
    const { CloudBackupService } = await import('../src/platform/cloud-backup.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    cloud = app.get(CloudBackupService);
    cloud.fetchFn = google.fetchFn as typeof fetch;
    await prisma.cloudBackup.deleteMany();

    admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/register').set(H).send({ clinicName: `Drive ${unique}`, name: 'Dona', email: ADMIN_EMAIL, password: PASSWORD }).expect(201);
    const setup = await admin.post('/api/platform/totp/setup').set(H).expect(201);
    secret = setup.body.secret;
    await admin.post('/api/platform/totp/enable').set(H).send({ code: totpCode(secret, currentStep()) }).expect(200);

    const email = app.get(EmailService);
    sent = [];
    jest.spyOn(email, 'enabled', 'get').mockReturnValue(true);
    jest.spyOn(email, 'send').mockImplementation(async (m: EmailMessage) => {
      sent.push(m);
    });
  });

  afterAll(async () => {
    await prisma?.cloudBackup.deleteMany();
    delete process.env.PLATFORM_ADMIN_EMAILS;
    await app?.close();
  });

  it('conectar exige código novo e senha; o retorno do Google cai no painel e guarda tudo cifrado', async () => {
    expect((await admin.get('/api/platform/drive').expect(200)).body).toMatchObject({ configured: true, connected: false });
    await admin.post('/api/platform/drive/connect').set(H).send({ code: '000000', password: BACKUP_PASSWORD }).expect(400);
    await admin.post('/api/platform/drive/connect').set(H).send({ code: await freshCode(), password: 'curta' }).expect(400);

    // Sem a permissão do Drive: não conecta e devolve a autorização.
    google.state.grantDrive = false;
    await connect('sem-permissao');
    expect((await admin.get('/api/platform/drive').expect(200)).body.connected).toBe(false);
    google.state.grantDrive = true;

    const state = await connect('conectado');
    const status = await admin.get('/api/platform/drive').expect(200);
    expect(status.body).toMatchObject({ connected: true, email: 'backups@gmail.com', connectedBy: ADMIN_EMAIL, keep: 30 });

    // O state é de uso único, e nada fica legível no banco.
    const replay = await admin.get('/api/google/callback').query({ code: 'outro', state }).expect(303);
    expect(replay.headers.location).toMatch(/drive=erro$/);
    const row = await prisma.cloudBackup.findUniqueOrThrow({ where: { id: 1 } });
    expect(JSON.stringify(row)).not.toContain('refresh-drive-secreto');
    expect(JSON.stringify(row)).not.toContain(BACKUP_PASSWORD);
  });

  it('backup agora: envia o arquivo cifrado com a senha e deixa só os 30 mais recentes', async () => {
    const res = await admin.post('/api/platform/drive/run').set(H).expect(200);
    expect(res.body.fileName).toMatch(/^senspsi-backup-\d{8}-\d{4}\.spbk$/);

    const start = google.calls.find((c) => c.url.includes('uploadType=resumable'))!;
    expect(start.headers.Authorization).toBe('Bearer access-2');
    expect(JSON.parse(start.body as string)).toMatchObject({ name: res.body.fileName, parents: ['pasta-1'] });
    const put = google.calls.find((c) => c.method === 'PUT')!;
    const lines = openBackup(Buffer.from(put.body as Uint8Array), BACKUP_PASSWORD).trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ format: 'senspsi-backup' });
    expect(lines.some((l) => l.t === 'User' && l.r.email === ADMIN_EMAIL)).toBe(true);

    // 31 antigos + 1 novo = 32: os 2 mais antigos vão para a lixeira do Drive.
    const trashed = google.calls.filter((c) => c.method === 'PATCH').map((c) => c.url.split('/').pop());
    expect(trashed).toEqual(['antigo-29', 'antigo-30']);

    const status = await admin.get('/api/platform/drive').expect(200);
    expect(status.body).toMatchObject({ lastFileName: res.body.fileName, lastError: null, running: false });
    expect(status.body.lastSuccessAt).not.toBeNull();
    const files = await admin.get('/api/platform/drive/files').expect(200);
    expect(files.body[0]).toMatchObject({ id: 'novo', size: 2000 });
  });

  it('falha no automático: registra no painel e avisa os administradores por e-mail', async () => {
    google.state.refreshValid = false;
    await cloud.daily();
    const status = await admin.get('/api/platform/drive').expect(200);
    expect(status.body.lastError).toMatch(/Conecte de novo/);
    expect(status.body.running).toBe(false);
    expect(sent.some((m) => m.to === ADMIN_EMAIL && m.subject === 'O backup diário do SensPsi falhou')).toBe(true);
    await admin.post('/api/platform/drive/run').set(H).expect(503);
    google.state.refreshValid = true;

    const backups = await admin.get('/api/platform/backups').expect(200);
    expect(backups.body.history.map((h: { action: string }) => h.action)).toEqual(expect.arrayContaining(['DRIVE_BACKUP', 'DRIVE_BACKUP_FAILED', 'DRIVE_CONNECT']));
  });

  it('trocar a senha exige código; desconectar revoga no Google', async () => {
    await admin.put('/api/platform/drive/password').set(H).send({ code: '000000', password: 'outra senha bem longa' }).expect(400);
    await admin.put('/api/platform/drive/password').set(H).send({ code: await freshCode(), password: 'outra senha bem longa' }).expect(204);

    const before = google.calls.length;
    await admin.delete('/api/platform/drive').set(H).expect(204);
    expect(google.calls.slice(before).some((c) => c.url.startsWith('https://oauth2.googleapis.com/revoke'))).toBe(true);
    expect((await admin.get('/api/platform/drive').expect(200)).body.connected).toBe(false);
    await admin.post('/api/platform/drive/run').set(H).expect(400);
  });
});
