/**
 * Painel da plataforma: só e-mails da lista + código 2FA; relatórios sem dados de pacientes;
 * planos; configurações cifradas que nunca devolvem segredos; trilha de tudo o que foi feito.
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { currentStep, totpCode } from '../src/platform/totp';
import { PrismaService } from '../src/prisma/prisma.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const ADMIN_EMAIL = `plataforma-${unique}@teste.local`;
const CLIENT_EMAIL = `cliente-${unique}@teste.local`;

describe('painel da plataforma (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: ReturnType<typeof request.agent>;
  let client: ReturnType<typeof request.agent>;
  let clientClinicId: string;
  let secret: string;

  beforeAll(async () => {
    // A configuração é lida ao importar o AppModule: as variáveis vêm antes.
    process.env.PLATFORM_ADMIN_EMAILS = `outra-${unique}@teste.local, ${ADMIN_EMAIL.toUpperCase()}`;
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/register').set(H).send({ clinicName: 'Plataforma', name: 'Dona', email: ADMIN_EMAIL, password: PASSWORD }).expect(201);
    client = request.agent(app.getHttpServer());
    const reg = await client
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: `Clínica Cliente ${unique}`, name: 'Dra. Cliente', email: CLIENT_EMAIL, password: PASSWORD })
      .expect(201);
    clientClinicId = reg.body.clinic.id;
    await client.post('/api/patients').set(H).send({ name: 'Paciente Sigiloso', cpf: '52998224725', consent: true }).expect(201);
  });

  afterAll(async () => {
    await prisma?.platformSetting.deleteMany({ where: { key: { in: ['EMAIL_FROM_NAME', 'BREVO_API_KEY'] } } });
    delete process.env.PLATFORM_ADMIN_EMAILS;
    await app?.close();
  });

  it('quem não está na lista não vê o painel (404)', async () => {
    expect((await client.get('/api/auth/me').expect(200)).body.platformAdmin).toBe(false);
    await client.get('/api/platform/status').expect(404);
    await client.get('/api/platform/overview').expect(404);
  });

  it('administrador sem 2FA: painel bloqueado até ativar', async () => {
    expect((await admin.get('/api/auth/me').expect(200)).body.platformAdmin).toBe(true);
    const status = await admin.get('/api/platform/status').expect(200);
    expect(status.body).toMatchObject({ totpEnabled: false, unlockedUntil: null });
    await admin.get('/api/platform/overview').expect(403);

    const setup = await admin.post('/api/platform/totp/setup').set(H).expect(201);
    secret = setup.body.secret;
    expect(setup.body.uri).toContain('otpauth://totp/');
    await admin.post('/api/platform/totp/enable').set(H).send({ code: '000000' }).expect(400);
    const enabled = await admin.post('/api/platform/totp/enable').set(H).send({ code: totpCode(secret, currentStep()) }).expect(200);
    expect(enabled.body.totpEnabled).toBe(true);
    expect(enabled.body.unlockedUntil).not.toBeNull();
  });

  it('relatórios e clínica: números, nunca dados de pacientes', async () => {
    const overview = await admin.get('/api/platform/overview').expect(200);
    expect(overview.body.clinics).toBeGreaterThanOrEqual(2);
    expect(overview.body.plans.map((p: { plan: string }) => p.plan)).toEqual(['FREE', 'PROFESSIONAL', 'CLINIC']);

    const list = await admin.get('/api/platform/clinics').query({ q: CLIENT_EMAIL }).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ id: clientClinicId, plan: 'PROFESSIONAL', onTrial: true, patients: 1, owner: { email: CLIENT_EMAIL } });

    const detail = await admin.get(`/api/platform/clinics/${clientClinicId}`).expect(200);
    expect(detail.body.counts.patients).toBe(1);
    const text = JSON.stringify(detail.body);
    expect(text).not.toContain('Sigiloso');
    expect(text).not.toContain('52998224725');
    expect(text).not.toContain('passwordHash');
  });

  it('fila do WhatsApp: filtra por situação e clínica, pagina e não mostra dados do paciente', async () => {
    await client.get('/api/platform/whatsapp/messages').expect(404);
    const patient = await prisma.patient.findFirstOrThrow({ where: { clinicId: clientClinicId } });
    const base = Date.now() - 60_000;
    await prisma.whatsAppMessage.createMany({
      data: Array.from({ length: 52 }, (_, i) => ({
        clinicId: clientClinicId,
        patientId: patient.id,
        kind: 'BIRTHDAY' as const,
        dedupeKey: `fila-${unique}-${i}`,
        status: i === 0 ? ('FAILED' as const) : ('SENT' as const),
        error: i === 0 ? 'Número sem WhatsApp' : null,
        jid: '5511999998888@s.whatsapp.net',
        createdAt: new Date(base + i * 1000),
      })),
    });

    const first = await admin.get('/api/platform/whatsapp/messages').query({ clinicId: clientClinicId }).expect(200);
    expect(first.body.items).toHaveLength(50);
    expect(first.body.items[0]).toMatchObject({ kind: 'BIRTHDAY', status: 'SENT', clinic: { id: clientClinicId }, appointmentStartsAt: null });
    expect(first.body.clinics).toContainEqual({ id: clientClinicId, name: `Clínica Cliente ${unique}` });
    const text = JSON.stringify(first.body);
    expect(text).not.toContain('Sigiloso');
    expect(text).not.toContain('99999');
    expect(text).not.toContain(patient.id);

    const second = await admin.get('/api/platform/whatsapp/messages').query({ clinicId: clientClinicId, cursor: first.body.nextCursor }).expect(200);
    expect(second.body.items).toHaveLength(2);
    expect(second.body.nextCursor).toBeNull();

    const failed = await admin.get('/api/platform/whatsapp/messages').query({ clinicId: clientClinicId, status: 'FAILED' }).expect(200);
    expect(failed.body.items).toEqual([expect.objectContaining({ status: 'FAILED', error: 'Número sem WhatsApp' })]);
    await admin.get('/api/platform/whatsapp/messages').query({ status: 'X' }).expect(400);
  });

  it('limpar a fila: apaga só as resolvidas com mais de 7 dias e registra na trilha', async () => {
    await client.post('/api/platform/whatsapp/messages/cleanup').set(H).expect(404);
    const patient = await prisma.patient.findFirstOrThrow({ where: { clinicId: clientClinicId } });
    const old = new Date(Date.now() - 8 * 86_400_000);
    const row = (key: string, status: 'SENT' | 'FAILED' | 'SKIPPED' | 'PENDING', createdAt: Date) => ({
      clinicId: clientClinicId,
      patientId: patient.id,
      kind: 'BIRTHDAY' as const,
      dedupeKey: `limpa-${unique}-${key}`,
      status,
      createdAt,
    });
    await prisma.whatsAppMessage.createMany({
      data: [row('enviada', 'SENT', old), row('falha', 'FAILED', old), row('ignorada', 'SKIPPED', old), row('fila', 'PENDING', old), row('recente', 'SENT', new Date())],
    });

    const res = await admin.post('/api/platform/whatsapp/messages/cleanup').set(H).expect(200);
    expect(res.body.deleted).toBeGreaterThanOrEqual(3);
    const left = await prisma.whatsAppMessage.findMany({ where: { dedupeKey: { startsWith: `limpa-${unique}-` } }, select: { dedupeKey: true } });
    expect(left.map((m) => m.dedupeKey).sort()).toEqual([`limpa-${unique}-fila`, `limpa-${unique}-recente`]);
    expect(await prisma.platformAuditLog.count({ where: { action: 'WHATSAPP_QUEUE_CLEANUP', email: ADMIN_EMAIL } })).toBe(1);
  });

  it('troca de plano fica registrada', async () => {
    await admin
      .put(`/api/platform/clinics/${clientClinicId}/plan`)
      .set(H)
      .send({ plan: 'PROFESSIONAL', cycle: 'ANNUAL', expiresAt: '2031-01-31T00:00:00.000Z' })
      .expect(200);
    await admin.put(`/api/platform/clinics/${clientClinicId}/plan`).set(H).send({ plan: 'OURO' }).expect(400);
    const detail = await admin.get(`/api/platform/clinics/${clientClinicId}`).expect(200);
    expect(detail.body).toMatchObject({ plan: 'PROFESSIONAL', planCycle: 'ANNUAL' });
  });

  it('configurações: validadas, cifradas e sem devolver segredos', async () => {
    // Chaves centrais não mudam pelo painel; pares incompletos são recusados.
    await admin.put('/api/platform/settings').set(H).send({ values: { DATABASE_URL: 'postgres://x' } }).expect(400);
    await admin.put('/api/platform/settings').set(H).send({ values: { GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: 'so-o-segredo' } }).expect(400);
    await admin.put('/api/platform/settings').set(H).send({ values: { REMINDER_HOURS_BEFORE: '500' } }).expect(400);

    const saved = await admin
      .put('/api/platform/settings')
      .set(H)
      .send({ values: { EMAIL_FROM_NAME: 'Nome pelo Painel', BREVO_API_KEY: 'xkeysib-segredo-9876' } })
      .expect(200);
    const brevo = saved.body.editable.find((s: { key: string }) => s.key === 'BREVO_API_KEY');
    expect(brevo).toMatchObject({ source: 'panel', display: '••••9876' });
    expect(JSON.stringify(saved.body)).not.toContain('segredo');
    expect(saved.body.locked.find((s: { key: string }) => s.key === 'RECORDS_ENCRYPTION_KEY')).toEqual({
      key: 'RECORDS_ENCRYPTION_KEY',
      label: expect.any(String),
      configured: true,
    });

    const row = await prisma.platformSetting.findUniqueOrThrow({ where: { key: 'BREVO_API_KEY' } });
    expect(row.valueEnc).not.toContain('segredo');

    const reverted = await admin.put('/api/platform/settings').set(H).send({ values: { EMAIL_FROM_NAME: null, BREVO_API_KEY: null } }).expect(200);
    expect(reverted.body.editable.find((s: { key: string }) => s.key === 'EMAIL_FROM_NAME').source).not.toBe('panel');
  });

  it('governança e trilha: registra ações sem guardar valores', async () => {
    const gov = await admin.get('/api/platform/governance').expect(200);
    expect(gov.body.lgpd.patients).toBeGreaterThanOrEqual(1);
    expect(gov.body.admins.find((a: { email: string }) => a.email === ADMIN_EMAIL)).toMatchObject({ hasAccount: true, totpEnabled: true });

    const audit = await admin.get('/api/platform/audit').expect(200);
    const mine = audit.body.filter((e: { email: string }) => e.email === ADMIN_EMAIL);
    const actions = mine.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['ENABLE_2FA', 'VIEW_CLINIC', 'CHANGE_PLAN', 'UPDATE_SETTINGS']));
    expect(JSON.stringify(mine)).not.toContain('segredo');
  });

  it('não redefine o próprio 2FA; bloquear exige o código de novo (sem repetir código)', async () => {
    const me = await admin.get('/api/auth/me').expect(200);
    await admin.delete(`/api/platform/admins/${me.body.id}/totp`).set(H).expect(403);

    await admin.post('/api/platform/lock').set(H).expect(204);
    await admin.get('/api/platform/overview').expect(403);
    // O código usado na ativação não vale de novo.
    const used = await prisma.user.findUniqueOrThrow({ where: { id: me.body.id }, select: { totpLastStep: true } });
    await admin.post('/api/platform/unlock').set(H).send({ code: totpCode(secret, used.totpLastStep!) }).expect(400);
  });
});
