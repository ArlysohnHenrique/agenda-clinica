/**
 * Agendamento online pela página pública: valor, pagamento na hora, limites contra robôs e cadastro de paciente existente.
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 * (A rota de agendar aceita 5 pedidos por hora por IP: este arquivo faz exatamente 5.)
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

/** CPF válido diferente a cada rodada (o CPF é único por clínica). */
function makeCpf(seed: number): string {
  const base = String(100_000_000 + ((Date.now() + seed * 7919) % 899_999_999)).slice(0, 9).split('').map(Number);
  const digit = (nums: number[]) => {
    const rest = (nums.reduce((sum, n, i) => sum + n * (nums.length + 1 - i), 0) * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const d1 = digit(base);
  return [...base, d1, digit([...base, d1])].join('');
}
const CPF_MARIA = makeCpf(1);
const CPF_CARLOS = makeCpf(2);
const CPF_JOANA = makeCpf(3);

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
      .send({ professionalId, startsAt, name: 'Maria Agendada', cpf: CPF_MARIA, phone, consent: true, birthDate: '1990-05-20', minutes: 60, ...extra });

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
    // A clínica define os valores de 30 min e de 1 hora e o WhatsApp de cada profissional.
    await admin
      .put(`/api/clinic/booking-options/${professionalId}`)
      .set(H)
      .send({ price30Cents: 5000, price60Cents: 8000, whatsappPhone: '(11) 98888-7777' })
      .expect(200);

    const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const res = await server().get(`/api/public/booking/${SLUG}/slots`).query({ professionalId, date, minutes: 60 }).expect(200);
    slots = res.body;
    expect(slots.length).toBeGreaterThan(6);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('cadastro antigo sem CPF (mesmo nome e telefone): recebe o CPF e não muda o resto (nem a preferência de WhatsApp)', async () => {
    const patient = await prisma.patient.create({
      data: { clinicId, name: 'Maria Agendada', phone: PHONE, whatsappOptIn: true, consentAt: new Date('2025-01-01'), archivedAt: new Date() },
    });

    await book(slots[0], PHONE, { whatsappOptIn: false }).expect(201);

    const after = await prisma.patient.findUniqueOrThrow({ where: { id: patient.id } });
    expect(after.whatsappOptIn).toBe(true);
    expect(after.consentAt).toEqual(new Date('2025-01-01'));
    // Volta para a lista, para o novo atendimento aparecer.
    expect(after.archivedAt).toBeNull();
    expect(after.cpf).toBe(CPF_MARIA);
    // O cadastro não tinha data de nascimento: recebe a informada no site.
    expect(after.birthDate).toEqual(new Date('1990-05-20'));
    expect(await prisma.patient.count({ where: { clinicId, phone: PHONE } })).toBe(1);

    // Sem pagar agora: o atendimento de 1 hora entra com o valor de 1 hora ("A receber") e sem cobrança.
    const appointment = await prisma.appointment.findFirstOrThrow({ where: { patientId: patient.id }, include: { payments: true } });
    expect(appointment.priceCents).toBe(8000);
    expect(appointment.endsAt.getTime() - appointment.startsAt.getTime()).toBe(60 * 60_000);
    expect(appointment.payments).toHaveLength(0);
    expect(appointment.notes).toContain('CPF informado no site foi adicionado ao cadastro');
  });

  it('CPF já cadastrado: agenda para esse paciente sem mostrar nem mudar o cadastro, e avisa a clínica das diferenças', async () => {
    const carlos = await prisma.patient.create({ data: { clinicId, name: 'Carlos Cadastro', cpf: CPF_CARLOS, phone: '11911112222', birthDate: new Date('1985-01-10'), consentAt: new Date() } });

    const res = await book(slots[5], '11933334444', { cpf: CPF_CARLOS, name: 'Outro Nome' }).expect(201);
    // A resposta pública não traz nada do cadastro.
    expect(JSON.stringify(res.body)).not.toMatch(/Carlos|11911112222/);

    const after = await prisma.patient.findUniqueOrThrow({ where: { id: carlos.id } });
    expect(after).toMatchObject({ name: 'Carlos Cadastro', phone: '11911112222', birthDate: new Date('1985-01-10') });
    expect(await prisma.patient.count({ where: { clinicId, cpf: CPF_CARLOS } })).toBe(1);
    const appointment = await prisma.appointment.findFirstOrThrow({ where: { patientId: carlos.id } });
    expect(appointment.notes).toContain('Nome informado: "Outro Nome" (no cadastro: "Carlos Cadastro")');
    expect(appointment.notes).toContain('Telefone informado: 11933334444 (no cadastro: 11911112222)');
    expect(appointment.notes).toContain('Nascimento informado: 20/05/1990 (no cadastro: 10/01/1985)');
  });

  it('com valores definidos, o paciente precisa escolher a duração (30 min ou 1 hora)', async () => {
    const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const res = await server().get(`/api/public/booking/${SLUG}/slots`).query({ professionalId, date }).expect(400);
    expect(res.body.message).toContain('duração');
    await server().get(`/api/public/booking/${SLUG}/slots`).query({ professionalId, date, minutes: 45 }).expect(400);
  });

  it('só o administrador define os valores, e só de profissionais da própria clínica', async () => {
    const other = request.agent(app.getHttpServer());
    await other
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Outra Agenda', name: 'Outro', email: `agenda-outra-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    await other.put(`/api/clinic/booking-options/${professionalId}`).set(H).send({ price30Cents: 1, price60Cents: 1, whatsappPhone: null }).expect(404);
    const list = await admin.get('/api/clinic/booking-options').expect(200);
    expect(list.body).toEqual([{ id: professionalId, name: 'Dra. Agenda', price30Cents: 5000, price60Cents: 8000, whatsappPhone: '(11) 98888-7777', needsApproval: false }]);
  });

  it('pagar agora: com o Mercado Pago conectado, devolve a página de pagamento e o WhatsApp do profissional', async () => {
    const before = await server().get(`/api/public/booking/${SLUG}`).expect(200);
    expect(before.body.acceptsPayments).toBe(false);
    expect(before.body.professionals[0].durations).toEqual([
      { minutes: 30, priceCents: 5000 },
      { minutes: 60, priceCents: 8000 },
    ]);
    // O WhatsApp do profissional só aparece depois de agendar.
    expect(JSON.stringify(before.body)).not.toContain('98888');

    await prisma.clinic.update({ where: { id: clinicId }, data: { mpAccessTokenEnc: 'conectado-no-teste', paymentsPassFees: false } });
    expect((await server().get(`/api/public/booking/${SLUG}`).expect(200)).body.acceptsPayments).toBe(true);

    // Meia hora: valor e duração de 30 minutos. Paciente nova com o celular da Maria (família): cria e avisa.
    const res = await book(slots[4], PHONE, { payNow: true, minutes: 30, cpf: CPF_JOANA, name: 'Joana Agendada' }).expect(201);
    expect(res.body.priceCents).toBe(5000);
    expect(new Date(res.body.endsAt).getTime() - new Date(res.body.startsAt).getTime()).toBe(30 * 60_000);
    expect(res.body).not.toHaveProperty('professionalWhatsapp');
    expect(res.body.paymentToken).toEqual(expect.any(String));

    const page = await server().get(`/api/public/payments/${res.body.paymentToken}`).expect(200);
    expect(page.body).toMatchObject({ status: 'PENDING', pixCents: 5000, cardCents: 5000, patientFirstName: 'Joana' });
    const joana = await prisma.patient.findFirstOrThrow({ where: { clinicId, cpf: CPF_JOANA }, include: { appointments: true } });
    expect(joana.appointments[0].notes).toContain('Telefone igual ao de: Maria Agendada');
    expect(joana.birthDate).toEqual(new Date('1990-05-20'));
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
    // 3 pelo site + 2 do teste anterior + 27 agora = 32 na última hora.
    const res = await book(slots[3], '11977776666').expect(429);
    expect(res.body.message).toContain('Muitos agendamentos');
  });
});
