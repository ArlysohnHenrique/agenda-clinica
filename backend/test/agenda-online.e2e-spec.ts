/**
 * Fase 4: aprovação do agendamento online, bloqueios de agenda, lista de espera e link pessoal do paciente.
 * Roda contra um PostgreSQL de TESTE, como os outros e2e.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const SLUG = `fase4-${unique}`;
const DAY = 86_400_000;

function makeCpf(seed: number): string {
  const base = String(100_000_000 + ((Date.now() + seed * 7919) % 899_999_999)).slice(0, 9).split('').map(Number);
  const digit = (nums: number[]) => {
    const rest = (nums.reduce((sum, n, i) => sum + n * (nums.length + 1 - i), 0) * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const d1 = digit(base);
  return [...base, d1, digit([...base, d1])].join('');
}

/** Dia (aaaa-mm-dd) daqui a n dias, no fuso de São Paulo. */
const dayAhead = (n: number) => new Date(Date.now() + n * DAY - 3 * 3_600_000).toISOString().slice(0, 10);

describe('agenda online completa (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let admin: ReturnType<typeof request.agent>;
  let pro: ReturnType<typeof request.agent>;
  let other: ReturnType<typeof request.agent>;
  let clinicId: string;
  let adminId: string;
  let proId: string;
  let waitlist: import('../src/waitlist/waitlist.service').WaitlistService;
  let appointments: import('../src/appointments/appointments.service').AppointmentsService;

  const server = () => request(app.getHttpServer());
  const slotsOf = async (professionalId: string, n: number) =>
    (await server().get(`/api/public/booking/${SLUG}/slots`).query({ professionalId, date: dayAhead(n) }).expect(200)).body as string[];
  const bookOnline = (professionalId: string, startsAt: string, seed: number, extra: Record<string, unknown> = {}) =>
    server()
      .post(`/api/public/booking/${SLUG}/appointments`)
      .set(H)
      .send({ professionalId, startsAt, name: `Paciente Site ${seed}`, cpf: makeCpf(seed + 500), phone: `1196666${String(1000 + seed)}`, consent: true, birthDate: '1990-05-20', ...extra });
  async function newPatient(name: string): Promise<string> {
    const res = await admin.post('/api/patients').set(H).send({ name, phone: '11987654321', consent: true }).expect(201);
    return res.body.id as string;
  }
  async function book(patientId: string, professionalId: string, startsAt: Date, agent = admin) {
    const res = await agent
      .post('/api/appointments')
      .set(H)
      .send({ patientId, professionalId, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 50 * 60_000).toISOString() });
    return res;
  }
  /** Horário cheio (hora local) daqui a n dias. */
  const at = (n: number, hour: number) => new Date(`${dayAhead(n)}T${String(hour).padStart(2, '0')}:00:00-03:00`);
  const portalToken = (url: string) => url.split('/paciente/')[1];

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const { WaitlistService } = await import('../src/waitlist/waitlist.service');
    const { AppointmentsService } = await import('../src/appointments/appointments.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    waitlist = app.get(WaitlistService);
    appointments = app.get(AppointmentsService);
    prisma = new PrismaClient();

    admin = request.agent(app.getHttpServer());
    pro = request.agent(app.getHttpServer());
    other = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Fase 4', name: 'Dra. Admin', email: `f4-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    adminId = reg.body.id;
    clinicId = reg.body.clinic.id;
    await prisma.clinic.update({ where: { id: clinicId }, data: { plan: 'CLINIC', planExpiresAt: null } });
    const proEmail = `f4-pro-${unique}@teste.local`;
    const created = await admin.post('/api/users').set(H).send({ name: 'Dr. Aprova', email: proEmail, role: 'PROFESSIONAL', password: PASSWORD }).expect(201);
    proId = created.body.id;
    await pro.post('/api/auth/login').set(H).send({ email: proEmail, password: PASSWORD }).expect(200);
    await other
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Outra', name: 'Outro Admin', email: `f4-outra-${unique}@teste.local`, password: PASSWORD })
      .expect(201);

    await admin.patch('/api/clinic').set(H).send({ slug: SLUG, onlineBookingEnabled: true }).expect(200);
    const items = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startMinute: 8 * 60, endMinute: 18 * 60, slotMinutes: 60 }));
    for (const id of [adminId, proId]) await admin.put(`/api/users/${id}/availability`).set(H).send({ items }).expect(200);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('WhatsApp dos avisos: o profissional preenche o seu; a recepção não tem', async () => {
    await pro.patch('/api/users/me/notice-phone').set(H).send({ whatsappPhone: '(11) 97777-6666' }).expect(204);
    expect((await pro.get('/api/auth/me').expect(200)).body.whatsappPhone).toBe('(11) 97777-6666');
    // O administrador vê o mesmo número nas opções do agendamento online.
    const options = (await admin.get('/api/clinic/booking-options').expect(200)).body as { id: string; whatsappPhone: string | null }[];
    expect(options.find((o) => o.id === proId)?.whatsappPhone).toBe('(11) 97777-6666');
    await pro.patch('/api/users/me/notice-phone').set(H).send({ whatsappPhone: 'abc' }).expect(400);
    await pro.patch('/api/users/me/notice-phone').set(H).send({ whatsappPhone: '' }).expect(204);
    expect((await pro.get('/api/auth/me').expect(200)).body.whatsappPhone).toBeNull();
  });

  it('aprovação: pedido do site fica reservado como "Aguardando aprovação"; o profissional aprova ou recusa', async () => {
    await pro.patch('/api/users/me/booking-approval').set(H).send({ enabled: true }).expect(204);
    expect((await pro.get('/api/auth/me').expect(200)).body.bookingNeedsApproval).toBe(true);
    const clinic = await server().get(`/api/public/booking/${SLUG}`).expect(200);
    expect(clinic.body.professionals.find((p: { id: string }) => p.id === proId).needsApproval).toBe(true);

    const slots = await slotsOf(proId, 3);
    const res = await bookOnline(proId, slots[0], 1, { payNow: true }).expect(201);
    expect(res.body).toMatchObject({ pendingApproval: true, paymentToken: null });
    const pending = await prisma.appointment.findFirstOrThrow({ where: { professionalId: proId, startsAt: new Date(slots[0]) } });
    expect(pending.status).toBe('PENDING');
    // O horário fica reservado.
    expect(await slotsOf(proId, 3)).not.toContain(slots[0]);

    const list = await pro.get('/api/appointments/pending').expect(200);
    expect(list.body.map((a: { id: string }) => a.id)).toContain(pending.id);
    // Ninguém marca "Aguardando aprovação" à mão.
    await admin.patch(`/api/appointments/${pending.id}`).set(H).send({ status: 'PENDING' }).expect(200);
    const confirmedOne = await book(await newPatient('Sem Pedido'), proId, at(4, 9)).then((r) => r.body.id as string);
    await admin.patch(`/api/appointments/${confirmedOne}`).set(H).send({ status: 'PENDING' }).expect(400);

    const declined = await pro.post(`/api/appointments/${pending.id}/decline`).set(H).expect(200);
    expect(declined.body.appointment.status).toBe('CANCELED');
    expect(declined.body.whatsapp.sent).toBe(false);
    await pro.post(`/api/appointments/${pending.id}/approve`).set(H).expect(400);
    expect(await slotsOf(proId, 3)).toContain(slots[0]);

    await bookOnline(proId, slots[1], 2).expect(201);
    const second = await prisma.appointment.findFirstOrThrow({ where: { professionalId: proId, startsAt: new Date(slots[1]) } });
    await other.post(`/api/appointments/${second.id}/approve`).set(H).expect(404);
    const approved = await pro.post(`/api/appointments/${second.id}/approve`).set(H).expect(200);
    expect(approved.body.appointment.status).toBe('SCHEDULED');

    // Sem aprovação ligada: entra direto como "Agendado".
    const adminSlots = await slotsOf(adminId, 3);
    const direct = await bookOnline(adminId, adminSlots[0], 3).expect(201);
    expect(direct.body.pendingApproval).toBe(false);
  });

  it('pedido sem resposta até 2 horas antes é cancelado sozinho', async () => {
    const patientId = await newPatient('Pedido Esquecido');
    const soon = new Date(Date.now() + 90 * 60_000);
    const appt = await prisma.appointment.create({
      data: { clinicId, patientId, professionalId: proId, startsAt: soon, endsAt: new Date(soon.getTime() + 50 * 60_000), status: 'PENDING', source: 'ONLINE' },
    });
    const later = new Date(Date.now() + 10 * DAY);
    const kept = await prisma.appointment.create({
      data: { clinicId, patientId, professionalId: proId, startsAt: later, endsAt: new Date(later.getTime() + 50 * 60_000), status: 'PENDING', source: 'ONLINE' },
    });
    await appointments.expirePending();
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe('CANCELED');
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: kept.id } })).status).toBe('PENDING');
    await prisma.appointment.update({ where: { id: kept.id }, data: { status: 'CANCELED' } });
  });

  it('bloqueios: tiram os horários do site, impedem marcar e listam as sessões já marcadas', async () => {
    const patientId = await newPatient('Já Marcado');
    const existing = await book(patientId, adminId, at(6, 10)).then((r) => r.body.id as string);

    // Profissional só bloqueia a própria agenda.
    await pro.post('/api/schedule-blocks').set(H).send({ professionalId: adminId, startsAt: at(6, 0), endsAt: at(7, 0), reason: 'Férias' }).expect(403);
    await admin.post('/api/schedule-blocks').set(H).send({ professionalId: adminId, startsAt: at(7, 0), endsAt: at(6, 0), reason: 'Férias' }).expect(400);
    const block = await admin
      .post('/api/schedule-blocks')
      .set(H)
      .send({ professionalId: adminId, startsAt: at(6, 0).toISOString(), endsAt: at(7, 0).toISOString(), reason: 'Férias' })
      .expect(201);
    expect(block.body.affected.map((a: { id: string }) => a.id)).toEqual([existing]);
    expect(await slotsOf(adminId, 6)).toHaveLength(0);
    // O outro profissional continua com horários.
    expect((await slotsOf(proId, 6)).length).toBeGreaterThan(0);

    const blocked = await book(patientId, adminId, at(6, 14)).then((r) => r);
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toContain('Férias');
    // A sessão que já existia continua marcada.
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: existing } })).status).toBe('SCHEDULED');

    // Clínica toda (feriado): vale para todos.
    const holiday = await admin.post('/api/schedule-blocks').set(H).send({ professionalId: null, startsAt: at(8, 0), endsAt: at(9, 0), reason: 'Feriado' }).expect(201);
    expect(await slotsOf(proId, 8)).toHaveLength(0);
    expect((await pro.get('/api/schedule-blocks').expect(200)).body.map((b: { id: string }) => b.id)).toContain(holiday.body.id);
    await pro.delete(`/api/schedule-blocks/${holiday.body.id}`).set(H).expect(403);
    await other.delete(`/api/schedule-blocks/${holiday.body.id}`).set(H).expect(404);
    await admin.delete(`/api/schedule-blocks/${holiday.body.id}`).set(H).expect(204);
    expect((await slotsOf(proId, 8)).length).toBeGreaterThan(0);
  });

  it('link do paciente: vê as sessões, remarca e cancela até 24 h antes; gerar outro link invalida o anterior', async () => {
    const patientId = await newPatient('Paula Portal');
    const far = await book(patientId, adminId, at(10, 9)).then((r) => r.body.id as string);
    const soon = new Date(Date.now() + 5 * 3_600_000);
    soon.setUTCMinutes(0, 0, 0);
    const near = await prisma.appointment.create({
      data: { clinicId, patientId, professionalId: adminId, startsAt: soon, endsAt: new Date(soon.getTime() + 50 * 60_000) },
    });

    await other.get(`/api/patients/${patientId}/portal-link`).expect(404);
    const link = await admin.get(`/api/patients/${patientId}/portal-link`).expect(200);
    const token = portalToken(link.body.url);
    expect((await admin.get(`/api/patients/${patientId}/portal-link`).expect(200)).body.url).toBe(link.body.url);

    const view = await server().get(`/api/public/portal/${token}`).expect(200);
    expect(view.body).toMatchObject({ clinicName: 'Clínica Fase 4', patientFirstName: 'Paula', changeDeadlineHours: 24 });
    const sessions = view.body.sessions as { id: string; canChange: boolean; payment: string }[];
    expect(sessions.find((s) => s.id === far)).toMatchObject({ canChange: true, payment: 'NONE' });
    expect(sessions.find((s) => s.id === near.id)?.canChange).toBe(false);
    expect(JSON.stringify(view.body)).not.toContain('11987654321');

    // Menos de 24 h: só falando com a clínica.
    await server().post(`/api/public/portal/${token}/appointments/${near.id}/cancel`).set(H).expect(403);
    await server().get(`/api/public/portal/${token}/appointments/${near.id}/slots`).query({ date: dayAhead(11) }).expect(403);

    const slots = (await server().get(`/api/public/portal/${token}/appointments/${far}/slots`).query({ date: dayAhead(11) }).expect(200)).body as string[];
    expect(slots.length).toBeGreaterThan(0);
    await server().post(`/api/public/portal/${token}/appointments/${far}/reschedule`).set(H).send({ startsAt: slots[0] }).expect(204);
    const moved = await prisma.appointment.findUniqueOrThrow({ where: { id: far } });
    expect(moved.startsAt.toISOString()).toBe(slots[0]);
    expect(moved.rescheduledAt).not.toBeNull();
    // Horário que não está livre não serve.
    await server().post(`/api/public/portal/${token}/appointments/${far}/reschedule`).set(H).send({ startsAt: at(11, 3).toISOString() }).expect(409);

    // Sessão de outro paciente: não encontrada.
    const stranger = await book(await newPatient('Outro Paciente'), adminId, at(12, 9)).then((r) => r.body.id as string);
    await server().post(`/api/public/portal/${token}/appointments/${stranger}/cancel`).set(H).expect(404);

    await server().post(`/api/public/portal/${token}/appointments/${far}/cancel`).set(H).expect(204);
    expect(await prisma.appointment.findUniqueOrThrow({ where: { id: far } })).toMatchObject({ status: 'CANCELED', patientReply: 'CANCELED' });
    // Sem Mercado Pago: não há pagamento pelo link.
    await server().post(`/api/public/portal/${token}/appointments/${near.id}/pay`).set(H).expect(400);

    const reset = await admin.post(`/api/patients/${patientId}/portal-link/reset`).set(H).expect(200);
    expect(reset.body.url).not.toBe(link.body.url);
    await server().get(`/api/public/portal/${token}`).expect(404);
    await server().get(`/api/public/portal/${portalToken(reset.body.url)}`).expect(200);
    await server().get('/api/public/portal/curto').expect(404);
  });

  it('lista de espera: sessão cancelada vira oferta para todos da lista; quem marcar primeiro leva', async () => {
    const ana = await newPatient('Ana Espera');
    const bia = await newPatient('Bia Espera');
    const canceler = await newPatient('Caio Cancela');
    await pro.post('/api/waitlist').set(H).send({ patientId: ana, professionalId: adminId }).expect(403);
    await admin.post('/api/waitlist').set(H).send({ patientId: ana, professionalId: adminId, notes: 'Prefere manhãs' }).expect(201);
    await admin.post('/api/waitlist').set(H).send({ patientId: ana, professionalId: adminId }).expect(409);
    const biaEntry = await admin.post('/api/waitlist').set(H).send({ patientId: bia, professionalId: adminId }).expect(201);
    expect((await pro.get('/api/waitlist').expect(200)).body).toHaveLength(0);
    expect((await admin.get('/api/waitlist').expect(200)).body).toHaveLength(2);

    const slot = at(15, 11);
    const appt = await book(canceler, adminId, slot).then((r) => r.body.id as string);
    await admin.patch(`/api/appointments/${appt}`).set(H).send({ status: 'CANCELED' }).expect(200);
    // (a sessão cancelada pelo link no teste anterior também vai para a lista)
    expect(await waitlist.offerFreedSlots()).toBeGreaterThanOrEqual(1);
    // A mesma sessão não é oferecida duas vezes.
    expect(await waitlist.offerFreedSlots()).toBe(0);

    const anaToken = portalToken((await admin.get(`/api/patients/${ana}/portal-link`).expect(200)).body.url);
    const biaToken = portalToken((await admin.get(`/api/patients/${bia}/portal-link`).expect(200)).body.url);
    const cancelerToken = portalToken((await admin.get(`/api/patients/${canceler}/portal-link`).expect(200)).body.url);
    const all = (await server().get(`/api/public/portal/${anaToken}`).expect(200)).body.offers as { id: string; startsAt: string }[];
    const offers = all.filter((o) => o.startsAt === slot.toISOString());
    expect(offers).toHaveLength(1);
    // Quem não está na lista não vê nem pega.
    expect((await server().get(`/api/public/portal/${cancelerToken}`).expect(200)).body.offers).toHaveLength(0);
    await server().post(`/api/public/portal/${cancelerToken}/offers/${offers[0].id}/claim`).set(H).expect(404);

    await server().post(`/api/public/portal/${anaToken}/offers/${offers[0].id}/claim`).set(H).expect(204);
    const claimed = await prisma.appointment.findFirstOrThrow({ where: { patientId: ana, startsAt: slot } });
    expect(claimed.status).toBe('SCHEDULED');
    await server().post(`/api/public/portal/${biaToken}/offers/${offers[0].id}/claim`).set(H).expect(409);
    const biaOffers = (await server().get(`/api/public/portal/${biaToken}`).expect(200)).body.offers as { id: string }[];
    expect(biaOffers.map((o) => o.id)).not.toContain(offers[0].id);
    // Ana saiu da lista (marcou); Bia continua.
    const left = (await admin.get('/api/waitlist').expect(200)).body as { id: string }[];
    expect(left.map((e) => e.id)).toEqual([biaEntry.body.id]);
    await admin.delete(`/api/waitlist/${biaEntry.body.id}`).set(H).expect(204);
    expect((await admin.get('/api/waitlist').expect(200)).body).toHaveLength(0);
  });
});
