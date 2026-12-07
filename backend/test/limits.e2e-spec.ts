/**
 * Limites dos planos e teste grátis: só travam o que é NOVO; nada existente é bloqueado ou apagado.
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { LimitsService } from '../src/billing/limits.service';
import { PrismaService } from '../src/prisma/prisma.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const SLUG = `limites-${unique}`;

function makeCpf(seed: number): string {
  const base = String(100_000_000 + ((Date.now() + seed * 7919) % 899_999_999)).slice(0, 9).split('').map(Number);
  const digit = (nums: number[]) => {
    const rest = (nums.reduce((sum, n, i) => sum + n * (nums.length + 1 - i), 0) * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const d1 = digit(base);
  return [...base, d1, digit([...base, d1])].join('');
}

describe('limites dos planos (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: ReturnType<typeof request.agent>;
  let clinicId: string;
  let adminId: string;
  let receptionistId: string;
  const patientIds: string[] = [];

  const setPlan = (plan: 'FREE' | 'PROFESSIONAL' | 'CLINIC') =>
    prisma.clinic.update({ where: { id: clinicId }, data: { plan, planExpiresAt: plan === 'FREE' ? null : new Date(Date.now() + 30 * 86_400_000), trialEndsAt: null } });
  const addUser = (role: string, n: number | string) =>
    admin.post('/api/users').set(H).send({ name: `Pessoa ${n}`, email: `p${n}-${unique}@teste.local`, role, password: PASSWORD });

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    admin = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: `Limites ${unique}`, name: 'Dra. Limite', email: `limite-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    adminId = reg.body.id;
    clinicId = reg.body.clinic.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('conta nova começa com 7 dias do Profissional', async () => {
    const status = await admin.get('/api/billing').expect(200);
    expect(status.body.plan).toBe('PROFESSIONAL');
    const days = (new Date(status.body.trialEndsAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
    expect(status.body.planLimits.FREE).toMatchObject({ maxPatients: 8, maxProfessionals: 1, maxReceptionists: 0, dailyPaymentLinks: 4, reminders: false });
  });

  it('Profissional: 1 profissional e 1 pessoa na recepção', async () => {
    const rec = await addUser('RECEPTIONIST', 1).expect(201);
    receptionistId = rec.body.id;
    expect((await addUser('RECEPTIONIST', 2).expect(403)).body.message).toContain('até 1 pessoa na recepção');
    expect((await addUser('PROFESSIONAL', 3).expect(403)).body.message).toContain('até 1 profissional');
    // Trocar a recepção para profissional também ocuparia uma vaga que não existe.
    await admin.patch(`/api/users/${receptionistId}`).set(H).send({ role: 'PROFESSIONAL' }).expect(403);
  });

  it('Gratuito: 8 pacientes ativos; arquivados não contam', async () => {
    await setPlan('FREE');
    for (let i = 1; i <= 8; i++) {
      const res = await admin.post('/api/patients').set(H).send({ name: `Paciente ${i}`, consent: true }).expect(201);
      patientIds.push(res.body.id);
    }
    const blocked = await admin.post('/api/patients').set(H).send({ name: 'Paciente 9', consent: true }).expect(403);
    expect(blocked.body.message).toContain('até 8 pacientes ativos');
    // Código para a tela mostrar o convite para assinar.
    expect(blocked.body).toMatchObject({ code: 'PLAN_LIMIT', limit: 'patients', plan: 'FREE' });

    await admin.post(`/api/patients/${patientIds[0]}/archive`).set(H).expect(201);
    const ninth = await admin.post('/api/patients').set(H).send({ name: 'Paciente 9', consent: true }).expect(201);
    patientIds.push(ninth.body.id);
    // Desarquivar também ocupa vaga.
    await admin.post(`/api/patients/${patientIds[0]}/unarchive`).set(H).expect(403);

    // O que já existe continua acessível.
    await admin.get(`/api/patients/${patientIds[0]}`).expect(200);
    await admin.get(`/api/patients/${patientIds[0]}/export`).expect(200);
    expect((await admin.get('/api/billing').expect(200)).body.usage).toMatchObject({ patients: 8, receptionists: 1 });
  });

  it('Gratuito: sem recepção nova e sem lembretes; a recepção que já existe continua', async () => {
    expect((await addUser('RECEPTIONIST', 4).expect(403)).body.message).toContain('não inclui recepção');
    const rec = await prisma.user.findUniqueOrThrow({ where: { id: receptionistId } });
    expect(rec.active).toBe(true);
    // Desativar e reativar exigiria uma vaga.
    await admin.patch(`/api/users/${receptionistId}`).set(H).send({ active: false }).expect(200);
    await admin.patch(`/api/users/${receptionistId}`).set(H).send({ active: true }).expect(403);

    expect((await admin.patch('/api/clinic').set(H).send({ remindersEnabled: true }).expect(403)).body.message).toContain('lembretes');
  });

  it('Gratuito: o agendamento online não cadastra paciente novo além do limite', async () => {
    await admin.patch('/api/clinic').set(H).send({ slug: SLUG, onlineBookingEnabled: true }).expect(200);
    const items = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startMinute: 8 * 60, endMinute: 18 * 60, slotMinutes: 50 }));
    await admin.put(`/api/users/${adminId}/availability`).set(H).send({ items }).expect(200);
    await admin.put(`/api/clinic/booking-options/${adminId}`).set(H).send({ price30Cents: 5000, price60Cents: 8000, whatsappPhone: '(11) 98888-7777' }).expect(200);
    const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const slots = (await request(app.getHttpServer()).get(`/api/public/booking/${SLUG}/slots`).query({ professionalId: adminId, date, minutes: 60 }).expect(200)).body;

    const res = await request(app.getHttpServer())
      .post(`/api/public/booking/${SLUG}/appointments`)
      .set(H)
      .send({ professionalId: adminId, startsAt: slots[0], name: 'Novo Paciente', cpf: makeCpf(11), phone: '11955550000', consent: true, birthDate: '1990-05-20', minutes: 60 })
      .expect(403);
    expect(res.body.message).toContain('não está recebendo novos pacientes');
    expect(await prisma.patient.count({ where: { clinicId, name: 'Novo Paciente' } })).toBe(0);
  });

  it('Gratuito: 4 cobranças por link por dia', async () => {
    const limits = app.get(LimitsService);
    expect(await limits.paymentLinksLeftToday(clinicId)).toBe(4);
    const startsAt = new Date(Date.now() + 86_400_000);
    for (let i = 0; i < 4; i++) {
      const appt = await prisma.appointment.create({
        data: { clinicId, patientId: patientIds[1], professionalId: adminId, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000) },
      });
      await prisma.payment.create({
        data: { clinicId, appointmentId: appt.id, token: randomBytes(32).toString('hex'), baseCents: 100, pixCents: 100, cardCents: 100, expiresAt: startsAt },
      });
    }
    expect(await limits.paymentLinksLeftToday(clinicId)).toBe(0);
    await expect(limits.assertCanCreatePaymentLink(clinicId)).rejects.toThrow('4 cobranças por link por dia');

    // Salas do Meet: 4 por dia, contadas pelo registro de criação.
    expect(await limits.meetingsLeftToday(clinicId)).toBe(4);
    await prisma.auditLog.createMany({
      data: [0, 1, 2, 3].map(() => ({ clinicId, userId: adminId, action: 'MEETING_CREATED', entity: 'Appointment', entityId: patientIds[1] })),
    });
    await expect(limits.assertCanCreateMeeting(clinicId)).rejects.toThrow('4 salas do Meet por dia');

    // Teste grátis acabou sem assinatura: a tela convida a assinar.
    await prisma.clinic.update({ where: { id: clinicId }, data: { trialEndsAt: new Date(Date.now() - 1000) } });
    expect((await admin.get('/api/billing').expect(200)).body).toMatchObject({ plan: 'FREE', demo: false, trialEnded: expect.any(String) });

    // Plano pago: sem limite.
    await setPlan('PROFESSIONAL');
    expect(await limits.paymentLinksLeftToday(clinicId)).toBeNull();
    expect(await limits.meetingsLeftToday(clinicId)).toBeNull();
    expect((await admin.get('/api/billing').expect(200)).body.trialEnded).toBeNull();
  });

  it('Clínica: até 10 profissionais (administrador conta) e recepção à vontade', async () => {
    await setPlan('CLINIC');
    await admin.patch(`/api/users/${receptionistId}`).set(H).send({ active: true }).expect(200);
    await addUser('RECEPTIONIST', 5).expect(201);
    await addUser('RECEPTIONIST', 6).expect(201);
    for (let i = 0; i < 9; i++) await addUser('PROFESSIONAL', `prof${i}`).expect(201);
    expect((await addUser('PROFESSIONAL', 'prof10').expect(403)).body.message).toContain('até 10 profissionais');
    await admin.post(`/api/patients/${patientIds[0]}/unarchive`).set(H).expect(201);
  });

  it('plano vencido volta ao Gratuito sem apagar nada', async () => {
    await prisma.clinic.update({ where: { id: clinicId }, data: { planExpiresAt: new Date(Date.now() - 1000) } });
    const status = await admin.get('/api/billing').expect(200);
    expect(status.body).toMatchObject({ plan: 'FREE', expiredPlan: 'CLINIC' });
    expect(status.body.usage).toMatchObject({ patients: 9, professionals: 10, receptionists: 3 });
    await admin.get(`/api/patients/${patientIds[0]}`).expect(200);
    await addUser('PROFESSIONAL', 'depois').expect(403);
  });
});
