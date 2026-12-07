/**
 * Painel da plataforma: backup do banco com senha, chave do prontuário e backups do Railway.
 * Roda contra um PostgreSQL de TESTE, como o platform.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { openBackup } from '../src/platform/backup-format';
import { currentStep, totpCode } from '../src/platform/totp';
import type { EmailMessage } from '../src/email/email.service';
import { PrismaService } from '../src/prisma/prisma.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const BACKUP_PASSWORD = 'uma senha longa de backup';
const ADMIN_EMAIL = `bkp-${unique}@teste.local`;

function binary(res: request.Response, cb: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

describe('backups e chave do prontuário (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: ReturnType<typeof request.agent>;
  let clinicId: string;
  let secret: string;
  let sent: EmailMessage[];
  let backupService: { fetchFn: typeof fetch };

  /** Um código "novo": libera o último passo usado, como se o próximo código do aplicativo tivesse saído. */
  const freshCode = async () => {
    await prisma.user.update({ where: { email: ADMIN_EMAIL }, data: { totpLastStep: null } });
    return totpCode(secret, currentStep());
  };

  beforeAll(async () => {
    process.env.PLATFORM_ADMIN_EMAILS = ADMIN_EMAIL;
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { EmailService } = await import('../src/email/email.service');
    const { BackupService } = await import('../src/platform/backup.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    backupService = app.get(BackupService);

    admin = request.agent(app.getHttpServer());
    const reg = await admin.post('/api/auth/register').set(H).send({ clinicName: `Backup ${unique}`, name: 'Dona', email: ADMIN_EMAIL, password: PASSWORD }).expect(201);
    clinicId = reg.body.clinic.id;
    const setup = await admin.post('/api/platform/totp/setup').set(H).expect(201);
    secret = setup.body.secret;
    await admin.post('/api/platform/totp/enable').set(H).send({ code: totpCode(secret, currentStep()) }).expect(200);

    // E-mails de aviso: capturados aqui, nada sai do servidor.
    const email = app.get(EmailService);
    sent = [];
    jest.spyOn(email, 'enabled', 'get').mockReturnValue(true);
    jest.spyOn(email, 'send').mockImplementation(async (m: EmailMessage) => {
      sent.push(m);
    });
  });

  afterAll(async () => {
    await prisma?.platformSetting.deleteMany({ where: { key: 'RAILWAY_API_TOKEN' } });
    delete process.env.PLATFORM_ADMIN_EMAILS;
    await app?.close();
  });

  it('chave do prontuário: só com um código novo, fica na trilha e avisa por e-mail', async () => {
    const overview = await admin.get('/api/platform/backups').expect(200);
    expect(overview.body.keyFingerprint).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
    expect(JSON.stringify(overview.body)).not.toContain(process.env.RECORDS_ENCRYPTION_KEY!);

    await admin.post('/api/platform/encryption-key/reveal').set(H).send({}).expect(400);
    await admin.post('/api/platform/encryption-key/reveal').set(H).send({ code: '000000' }).expect(400);
    // O código usado para liberar o painel não vale de novo.
    const me = await prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL }, select: { totpLastStep: true } });
    await admin.post('/api/platform/encryption-key/reveal').set(H).send({ code: totpCode(secret, me.totpLastStep!) }).expect(400);

    const res = await admin.post('/api/platform/encryption-key/reveal').set(H).send({ code: await freshCode() }).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ key: process.env.RECORDS_ENCRYPTION_KEY, fingerprint: overview.body.keyFingerprint });

    const after = await admin.get('/api/platform/backups').expect(200);
    expect(after.body.lastKeyView.email).toBe(ADMIN_EMAIL);
    expect(sent.some((m) => m.to === ADMIN_EMAIL && m.subject.includes('chave de criptografia'))).toBe(true);
    expect(JSON.stringify(sent)).not.toContain(process.env.RECORDS_ENCRYPTION_KEY!);
  });

  it('backup do banco: arquivo cifrado com a senha, completo e conferível', async () => {
    await admin.post('/api/platform/backups/download').set(H).send({ code: await freshCode(), password: 'curta' }).expect(400);
    await admin.post('/api/platform/backups/download').set(H).send({ code: '123456', password: BACKUP_PASSWORD }).expect(400);

    const res = await admin
      .post('/api/platform/backups/download')
      .set(H)
      .send({ code: await freshCode(), password: BACKUP_PASSWORD })
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="senspsi-backup-\d{8}-\d{4}\.spbk"/);
    const file = res.body as Buffer;
    expect(file.subarray(0, 4).toString()).toBe('SPBK');
    expect(file.includes(Buffer.from(ADMIN_EMAIL))).toBe(false);

    const lines = openBackup(file, BACKUP_PASSWORD).trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ format: 'senspsi-backup', version: 1 });
    expect(lines[0].tables).toEqual(expect.arrayContaining(['Clinic', 'User']));
    expect(lines[0].tables).not.toContain('_prisma_migrations');
    expect(lines.some((l) => l.t === 'Clinic' && l.r.id === clinicId)).toBe(true);
    expect(lines.some((l) => l.t === 'User' && l.r.email === ADMIN_EMAIL)).toBe(true);
    const end = lines[lines.length - 1];
    expect(end).toEqual({ end: true, rows: lines.length - 2 });

    expect(() => openBackup(file, 'senha errada qualquer')).toThrow();
    const tampered = Buffer.from(file);
    tampered[100] ^= 1;
    expect(() => openBackup(tampered, BACKUP_PASSWORD)).toThrow();

    const overview = await admin.get('/api/platform/backups').expect(200);
    expect(overview.body.lastDownload.email).toBe(ADMIN_EMAIL);
    expect(overview.body.lastDownload.detail).toMatch(/MB · \d+ registros · \d+ tabelas/);
    expect(JSON.stringify(overview.body)).not.toContain(BACKUP_PASSWORD);
    expect(sent.some((m) => m.subject.includes('backup completo'))).toBe(true);
  });

  it('backups do Railway: sem token avisa; com token lista e cria (token de projeto ou de conta)', async () => {
    expect((await admin.get('/api/platform/backups/railway').expect(200)).body).toEqual({ configured: false });

    await admin.put('/api/platform/settings').set(H).send({ values: { RAILWAY_API_TOKEN: 'token-de-teste' } }).expect(200);
    const calls: { headers: Record<string, string>; query: string }[] = [];
    backupService.fetchFn = (async (_url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      const { query } = JSON.parse(init.body as string) as { query: string };
      calls.push({ headers, query });
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      // Este token é de conta: o cabeçalho de token de projeto é recusado.
      if (headers['Project-Access-Token'] && !query.includes('projectToken')) return json({ errors: [{ message: 'Not Authorized' }] });
      if (query.includes('projectToken')) return json({ data: { projectToken: { environmentId: 'env-1' } } });
      if (query.includes('environment(')) {
        return json({
          data: {
            environment: {
              volumeInstances: {
                edges: [
                  { node: { id: 'vol-app', mountPath: '/app/data', sizeMB: 500, currentSizeMB: 10, service: { name: 'agenda-clinica' } } },
                  { node: { id: 'vol-pg', mountPath: '/var/lib/postgresql/data', sizeMB: 5000, currentSizeMB: 320, service: { name: 'Postgres' } } },
                ],
              },
            },
          },
        });
      }
      if (query.includes('volumeInstanceBackupCreate')) return json({ data: { volumeInstanceBackupCreate: { workflowId: 'wf-1' } } });
      return json({
        data: {
          volumeInstanceBackupList: [
            { id: 'b1', name: 'antigo', createdAt: '2026-12-01T03:00:00Z', expiresAt: '2026-12-07T03:00:00Z', usedMB: 300, referencedMB: 300 },
            { id: 'b2', name: 'novo', createdAt: '2026-12-06T03:00:00Z', expiresAt: null, usedMB: 12, referencedMB: 320 },
          ],
          volumeInstanceBackupScheduleList: [{ id: 's1', name: 'Diário', kind: 'DAILY', retentionSeconds: 518400 }],
        },
      });
    }) as typeof fetch;

    const res = await admin.get('/api/platform/backups/railway').expect(200);
    expect(res.body).toMatchObject({
      configured: true,
      volume: { id: 'vol-pg', service: 'Postgres', currentSizeMB: 320 },
      schedules: [{ kind: 'DAILY' }],
      backups: [{ id: 'b2' }, { id: 'b1' }],
    });
    expect(calls.some((c) => c.headers.Authorization === 'Bearer token-de-teste')).toBe(true);
    expect(calls.some((c) => c.query.includes('volumeInstanceBackupList') && c.query.length > 0)).toBe(true);

    await admin.post('/api/platform/backups/railway').set(H).expect(204);
    const create = calls.find((c) => c.query.includes('volumeInstanceBackupCreate'))!;
    expect(create.headers.Authorization).toBe('Bearer token-de-teste');
    const audit = await admin.get('/api/platform/backups').expect(200);
    expect(audit.body.history.map((h: { action: string }) => h.action)).toEqual(expect.arrayContaining(['RAILWAY_BACKUP', 'BACKUP_DOWNLOAD', 'KEY_REVEAL']));
  });
});
