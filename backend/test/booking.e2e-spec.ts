/**
 * Agendamento online pela página pública: limites contra robôs e cadastro de paciente existente.
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 * (A rota de agendar aceita 5 pedidos por hora por IP: este arquivo faz no máximo 4.)
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';
const SLUG = `agenda-${unique}`;
const PHONE = '11955554444';

describe('agendamento online (e2e)', () => {
  let app: NestExpressApplication;
  let admin: ReturnType<typeof request.agent>;
  let prisma: PrismaClient;
  let clinicId: string;
  let professionalId: string;
  let slots: string[];

  const server = () => request(app.getHttpServer());
  const book = (startsAt: string, phone: string, extra: Record<string, unknown> = {}) =>
    server()
      .post(`/api/public/booking/${SLUG}/appointments`)
      .set(H)
      .send({ professionalId, startsAt, name: 'Maria Agendada', phone, consent: true, ...extra });

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = new PrismaClient();

    admin = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Agenda', name: 'Dra. Agenda', email: `agenda-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    professionalId = reg.body.id;
    clinicId = (await prisma.user.findUniqueOrThrow({ where: { id: professionalId } })).clinicId;

    await admin.patch('/api/clinic').set(H).send({ slug: SLUG, onlineBookingEnabled: true }).expect(200);
    const items = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startMinute: 8 * 60, endMinute: 18 * 60, slotMinutes: 50 }));
    await admin.put(`/api/users/${professionalId}/availability`).set(H).send({ items }).expect(200);

    const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const res = await server().get(`/api/public/booking/${SLUG}/slots`).query({ professionalId, date }).expect(200);
    slots = res.body;
    expect(slots.length).toBeGreaterThan(3);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('paciente já cadastrado: o agendamento não muda o cadastro dele (nem a preferência de WhatsApp)', async () => {
    const patient = await prisma.patient.create({
      data: { clinicId, name: 'Maria Agendada', phone: PHONE, whatsappOptIn: true, consentAt: new Date('2025-01-01'), archivedAt: new Date() },
    });

    await book(slots[0], PHONE, { whatsappOptIn: false }).expect(201);

    const after = await prisma.patient.findUniqueOrThrow({ where: { id: patient.id } });
    expect(after.whatsappOptIn).toBe(true);
    expect(after.consentAt).toEqual(new Date('2025-01-01'));
    // Volta para a lista, para o novo atendimento aparecer.
    expect(after.archivedAt).toBeNull();
    expect(await prisma.patient.count({ where: { clinicId, phone: PHONE } })).toBe(1);
  });

  it('o mesmo telefone não acumula mais de 3 agendamentos em aberto', async () => {
    const patient = await prisma.patient.findFirstOrThrow({ where: { clinicId, phone: PHONE } });
    for (const startsAt of [slots[1], slots[2]]) {
      const start = new Date(startsAt);
      await prisma.appointment.create({
        data: { clinicId, patientId: patient.id, professionalId, startsAt: start, endsAt: new Date(start.getTime() + 50 * 60_000), source: 'ONLINE' },
      });
    }
    const res = await book(slots[3], PHONE).expect(429);
    expect(res.body.message).toContain('fale com a clínica');
  });

  it('a clínica recebe no máximo 30 agendamentos pela internet por hora (robô trocando de IP)', async () => {
    const bot = await prisma.patient.create({ data: { clinicId, name: 'Robô', phone: '11900000000' } });
    const base = Date.now() + 30 * 86_400_000;
    await prisma.appointment.createMany({
      data: Array.from({ length: 27 }, (_, i) => ({
        clinicId,
        patientId: bot.id,
        professionalId,
        startsAt: new Date(base + i * 3_600_000),
        endsAt: new Date(base + i * 3_600_000 + 50 * 60_000),
        source: 'ONLINE' as const,
      })),
    });
    // 1 pelo site + 2 do teste anterior + 27 agora = 30 na última hora.
    const res = await book(slots[3], '11977776666').expect(429);
    expect(res.body.message).toContain('Muitos agendamentos');
  });
});
