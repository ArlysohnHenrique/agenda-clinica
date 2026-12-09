/**
 * WhatsApp embutido: o que entra na fila, o que sai, e as respostas 1/2/3 do paciente.
 * A conexão de verdade é trocada por uma falsa (guarda as mensagens em vez de enviar).
 */
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { zonedParts, zonedToUtc } from '../src/common/timezone';
import { PrismaService } from '../src/prisma/prisma.service';
import { DemoService } from '../src/demo/demo.service';
import { SettingsService } from '../src/settings/settings.service';
import { WaConnectionService } from '../src/whatsapp/wa-connection.service';
import { DEMO_SKIP, WaOutboxService } from '../src/whatsapp/wa-outbox.service';
import { WaTemplatesService } from '../src/whatsapp/wa-templates.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const HOUR = 3_600_000;
const TZ = 'America/Sao_Paulo';

function makeCpf(seed: number): string {
  const base = String(100_000_000 + ((Date.now() + seed * 7919) % 899_999_999)).slice(0, 9).split('').map(Number);
  const digit = (nums: number[]) => {
    const rest = (nums.reduce((sum, n, i) => sum + n * (nums.length + 1 - i), 0) * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const d1 = digit(base);
  return [...base, d1, digit([...base, d1])].join('');
}

describe('WhatsApp embutido (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let outbox: WaOutboxService;
  let admin: ReturnType<typeof request.agent>;
  let adminId: string;
  let clinicId: string;
  let patientId: string;
  const sent: { jid: string; text: string }[] = [];
  const lastText = () => sent[sent.length - 1]?.text ?? '';

  const fakeConnection = {
    isOpen: true,
    setInboundHandler: () => undefined,
    status: () => ({ state: 'open', qr: null, phone: '5511900000000', connectedAt: null, lastError: null }),
    resolveJid: async (n: string) => `${n}@s.whatsapp.net`,
    sendText: async (jid: string, text: string) => {
      sent.push({ jid, text });
    },
    start: async () => undefined,
    logout: async () => undefined,
  };

  const book = async (hoursAhead: number) => {
    const startsAt = new Date(Date.now() + hoursAhead * HOUR);
    const res = await admin
      .post('/api/appointments')
      .set(H)
      .send({ patientId, professionalId: adminId, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 50 * 60_000).toISOString() })
      .expect(201);
    return res.body.id as string;
  };
  const messages = (appointmentId: string) => prisma.whatsAppMessage.findMany({ where: { appointmentId }, orderBy: { createdAt: 'asc' } });
  /** Marca o atendimento como criado há tempo (os lembretes não saem logo depois do aviso de agendamento). */
  const age = (id: string) => prisma.appointment.update({ where: { id }, data: { createdAt: new Date(Date.now() - 10 * HOUR) } });

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const { configureApp } = await import('../src/app.setup');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WaConnectionService)
      .useValue(fakeConnection)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    outbox = app.get(WaOutboxService);
    outbox.pause = async () => undefined;

    // Envio pelo WhatsApp próprio ligado só neste teste.
    const settings = app.get(SettingsService);
    const original = settings.get.bind(settings);
    jest.spyOn(settings, 'get').mockImplementation(((key: string) => (key === 'WHATSAPP_PROVIDER' ? 'baileys' : original(key as never))) as never);

    admin = request.agent(app.getHttpServer());
    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: `Zap ${unique}`, name: 'Dra. Zap', email: `zap-${unique}@teste.local`, password: 'senhaDeTeste123' })
      .expect(201);
    adminId = reg.body.id;
    clinicId = reg.body.clinic.id;
    await admin.patch('/api/clinic').set(H).send({ remindersEnabled: true, waBirthday: true }).expect(200);

    const today = zonedParts(new Date(), TZ).ymd;
    const patient = await admin
      .post('/api/patients')
      .set(H)
      .send({ name: 'Maria Teste', phone: '(32) 99958-2048', consent: true, whatsappOptIn: true, birthDate: `1990-${today.slice(5)}` })
      .expect(201);
    patientId = patient.body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('agendou: avisa o paciente com dia e horário', async () => {
    const id = await book(30);
    expect(await outbox.drain()).toBe(1);
    expect(lastText()).toContain('Maria!');
    expect(lastText()).toContain('marcada');
    expect((await messages(id))[0]).toMatchObject({ kind: 'BOOKED', status: 'SENT', jid: '5532999582048@s.whatsapp.net', asksReply: false });
  });

  it('lembrete de 24h pede confirmação; "1" confirma a sessão', async () => {
    const id = await book(20);
    await age(id);
    await outbox.drain(); // aviso de agendamento
    await outbox.scheduleReminders();
    expect(await outbox.drain()).toBe(1);
    expect(lastText()).toContain('*1* - Confirmar');

    // Resposta vindo do número sem o nono dígito (comum em celulares antigos).
    await outbox.handleInbound({ jids: ['553299582048@s.whatsapp.net'], text: '1' });
    const appt = await prisma.appointment.findUniqueOrThrow({ where: { id } });
    expect(appt).toMatchObject({ status: 'CONFIRMED', patientReply: 'CONFIRMED' });
    expect(lastText()).toContain('confirmada');
    expect(appt.reminderSentAt).not.toBeNull();

    // O lembrete de 2h não pede resposta de novo.
    await outbox.scheduleReminders(new Date(appt.startsAt.getTime() - 90 * 60_000));
    await outbox.drain();
    expect((await messages(id)).find((m) => m.kind === 'REMINDER_2H')).toBeDefined();
  });

  it('"2" cancela e "3" pede para remarcar', async () => {
    const a = await book(22);
    await age(a);
    await outbox.drain();
    await outbox.scheduleReminders();
    await outbox.drain();
    await outbox.handleInbound({ jids: ['5532999582048@s.whatsapp.net'], text: 'cancelar' });
    expect(await prisma.appointment.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ status: 'CANCELED', patientReply: 'CANCELED' });
    expect(lastText()).toContain('cancelada');

    const b = await book(23);
    await age(b);
    await outbox.drain();
    await outbox.scheduleReminders();
    await outbox.drain();
    await outbox.handleInbound({ jids: ['5532999582048@s.whatsapp.net'], text: '3' });
    expect(await prisma.appointment.findUniqueOrThrow({ where: { id: b } })).toMatchObject({ status: 'SCHEDULED', patientReply: 'RESCHEDULE' });
    expect(lastText()).toContain('remarcar');
  });

  it('texto que não é opção recebe o aviso de conversa automática uma vez só', async () => {
    const before = sent.length;
    await outbox.handleInbound({ jids: ['5532999582048@s.whatsapp.net'], text: 'bom dia!' });
    expect(lastText()).toContain('conversa é automática');
    await outbox.handleInbound({ jids: ['5532999582048@s.whatsapp.net'], text: 'alô?' });
    expect(sent.length).toBe(before + 1);
    // Quem nunca recebeu mensagem nossa não recebe resposta.
    await outbox.handleInbound({ jids: ['5511988887777@s.whatsapp.net'], text: '1' });
    expect(sent.length).toBe(before + 1);
  });

  it('clínica cancelou ou remarcou: avisa o paciente', async () => {
    const id = await book(40);
    await outbox.drain();
    await admin.patch(`/api/appointments/${id}`).set(H).send({ status: 'CANCELED' }).expect(200);
    await outbox.drain();
    expect(lastText()).toContain('foi cancelada');

    const other = await book(50);
    await outbox.drain();
    const newStart = new Date(Date.now() + 60 * HOUR);
    await admin
      .patch(`/api/appointments/${other}`)
      .set(H)
      .send({ startsAt: newStart.toISOString(), endsAt: new Date(newStart.getTime() + 50 * 60_000).toISOString() })
      .expect(200);
    await outbox.drain();
    expect(lastText()).toContain('mudou de horário');
  });

  it('desligado para o paciente ou no plano Gratuito: não manda', async () => {
    await admin
      .patch(`/api/patients/${patientId}`)
      .set(H)
      .send({ waPrefs: { booked: false } })
      .expect(200);
    const id = await book(70);
    await outbox.drain();
    expect((await messages(id))[0]).toMatchObject({ status: 'SKIPPED', error: 'Desligado para este paciente' });
    await admin.patch(`/api/patients/${patientId}`).set(H).send({ waPrefs: null }).expect(200);

    await prisma.clinic.update({ where: { id: clinicId }, data: { plan: 'FREE', planExpiresAt: null, trialEndsAt: null } });
    const free = await book(80);
    expect(await messages(free)).toHaveLength(0);
    await prisma.clinic.update({ where: { id: clinicId }, data: { plan: 'PROFESSIONAL', planExpiresAt: new Date(Date.now() + 30 * 24 * HOUR) } });
  });

  it('a escolha do paciente vale mais que a da clínica', async () => {
    await admin.patch('/api/clinic').set(H).send({ waReminder24h: false }).expect(200);
    const id = await book(21);
    await age(id);
    await outbox.drain();
    await outbox.scheduleReminders();
    expect((await messages(id)).some((m) => m.kind === 'REMINDER_24H')).toBe(false);

    await admin
      .patch(`/api/patients/${patientId}`)
      .set(H)
      .send({ waPrefs: { reminder24h: true } })
      .expect(200);
    await outbox.scheduleReminders();
    await outbox.drain();
    expect((await messages(id)).find((m) => m.kind === 'REMINDER_24H')).toMatchObject({ status: 'SENT' });
    await admin.patch(`/api/patients/${patientId}`).set(H).send({ waPrefs: null }).expect(200);
    await admin.patch('/api/clinic').set(H).send({ waReminder24h: true, waBirthday: false }).expect(200);
  });

  it('aniversário: uma mensagem por ano, a partir das 9h da clínica', async () => {
    const today = zonedParts(new Date(), TZ).ymd;
    // A clínica desligou os parabéns: só sai para quem tem a exceção ligada.
    await outbox.scheduleBirthdays(zonedToUtc(today, 12 * 60, TZ));
    expect(await prisma.whatsAppMessage.count({ where: { patientId, kind: 'BIRTHDAY' } })).toBe(0);
    await admin
      .patch(`/api/patients/${patientId}`)
      .set(H)
      .send({ waPrefs: { birthday: true } })
      .expect(200);
    await outbox.scheduleBirthdays(zonedToUtc(today, 8 * 60, TZ));
    expect(await prisma.whatsAppMessage.count({ where: { patientId, kind: 'BIRTHDAY' } })).toBe(0);

    await outbox.scheduleBirthdays(zonedToUtc(today, 12 * 60, TZ));
    await outbox.scheduleBirthdays(zonedToUtc(today, 13 * 60, TZ));
    expect(await prisma.whatsAppMessage.count({ where: { patientId, kind: 'BIRTHDAY' } })).toBe(1);
    await outbox.drain();
    expect(lastText()).toContain('Maria');
    expect(lastText()).toContain(`Zap ${unique}`);
  });

  it('texto editado no painel é o que sai (e volta ao padrão)', async () => {
    const templates = app.get(WaTemplatesService);
    await expect(templates.update('BOOKED', ['Oi {nome}! {link_pagamento}'], adminId)).rejects.toThrow('Campo desconhecido');
    await expect(templates.update('REMINDER_24H', ['Lembrete {dia} {hora}'], adminId)).rejects.toThrow('{opcoes}');
    await templates.update('BOOKED', ['Oi {nome}, combinado: {dia} às {hora}.\n\n{contato}'], adminId);
    const custom = templates.list().find((t) => t.key === 'BOOKED')!;
    expect(custom).toMatchObject({ custom: true, variants: ['Oi {nome}, combinado: {dia} às {hora}.\n\n{contato}'] });

    await book(90);
    await outbox.drain();
    expect(lastText()).toMatch(/^Oi Maria, combinado: .+ às \d\d:\d\d\.$/);

    await templates.reset('BOOKED');
    await book(95);
    await outbox.drain();
    expect(lastText()).toContain('marcada');
  });

  it('cobrança: vai sozinha pelo WhatsApp do sistema; quando não dá, diz o motivo', async () => {
    await prisma.clinic.update({ where: { id: clinicId }, data: { mpAccessTokenEnc: 'conectado-no-teste', paymentsPassFees: false } });
    const startsAt = new Date(Date.now() + 100 * HOUR);
    const appt = await admin
      .post('/api/appointments')
      .set(H)
      .send({ patientId, professionalId: adminId, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 50 * 60_000).toISOString(), priceCents: 15000 })
      .expect(201);
    const id = appt.body.id as string;
    await outbox.drain();

    const manual = await admin.post(`/api/appointments/${id}/payment-link`).set(H).send({}).expect(201);
    expect(manual.body.whatsapp).toBeUndefined();

    const before = sent.length;
    const auto = await admin.post(`/api/appointments/${id}/payment-link`).set(H).send({ sendWhatsApp: true }).expect(201);
    expect(auto.body.whatsapp).toEqual({ sent: true });
    expect(sent.length).toBe(before + 1);
    expect(lastText()).toContain(auto.body.url);
    expect(lastText()).toContain('Valor: R$ 150,00');
    expect((await messages(id)).find((m) => m.kind === 'PAYMENT')).toMatchObject({ status: 'SENT' });

    // Sem autorização do paciente: a tela abre o WhatsApp da equipe.
    await prisma.patient.update({ where: { id: patientId }, data: { whatsappOptIn: false } });
    const noOptIn = await admin.post(`/api/appointments/${id}/payment-link`).set(H).send({ sendWhatsApp: true }).expect(201);
    expect(noOptIn.body.whatsapp).toMatchObject({ sent: false, reason: expect.stringContaining('autorizou') });
    await prisma.patient.update({ where: { id: patientId }, data: { whatsappOptIn: true } });

    fakeConnection.isOpen = false;
    const offline = await admin.post(`/api/appointments/${id}/payment-link`).set(H).send({ sendWhatsApp: true }).expect(201);
    expect(offline.body.whatsapp).toMatchObject({ sent: false, reason: expect.stringContaining('desconectado') });
    fakeConnection.isOpen = true;
    expect(sent.length).toBe(before + 1);
  });

  it('conta de demonstração: nada sai pelo WhatsApp do sistema (nem fila, nem botão)', async () => {
    const id = await book(120);
    const before = sent.length;
    const spy = jest.spyOn(app.get(DemoService), 'isDemoClinic').mockImplementation(async (c: string) => c === clinicId);
    try {
      await outbox.drain();
      const pending = await messages(id);
      expect(pending.length).toBeGreaterThan(0);
      expect(pending.every((m) => m.status === 'SKIPPED' && m.error === DEMO_SKIP)).toBe(true);

      const now = await admin.post(`/api/appointments/${id}/whatsapp/reminder`).set(H).expect(200);
      expect(now.body).toEqual({ sent: false, reason: DEMO_SKIP });
      expect(sent.length).toBe(before);
    } finally {
      spy.mockRestore();
    }
  });

  it('botões do agendamento: link da sala e lembrete saem pelo WhatsApp do sistema', async () => {
    const id = await book(110);
    await outbox.drain();

    // Sem sala criada: diz o motivo e nada sai.
    const before = sent.length;
    const noRoom = await admin.post(`/api/appointments/${id}/whatsapp/meeting-link`).set(H).expect(200);
    expect(noRoom.body).toMatchObject({ sent: false, reason: expect.stringContaining('sala do Meet') });

    await prisma.appointment.update({ where: { id }, data: { videoCall: true, meetingUrl: 'https://meet.google.com/abc-defg-hij' } });
    const link = await admin.post(`/api/appointments/${id}/whatsapp/meeting-link`).set(H).expect(200);
    expect(link.body).toEqual({ sent: true });
    expect(lastText()).toContain('https://meet.google.com/abc-defg-hij');
    expect(lastText()).toContain('Pedir para participar');

    // Lembrete na hora: pede a confirmação e a resposta "1" funciona.
    const reminder = await admin.post(`/api/appointments/${id}/whatsapp/reminder`).set(H).expect(200);
    expect(reminder.body).toEqual({ sent: true });
    expect(lastText()).toContain('*1* - Confirmar');
    expect(sent.length).toBe(before + 2);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id } })).reminderSentAt).not.toBeNull();
    await outbox.handleInbound({ jids: ['5532999582048@s.whatsapp.net'], text: '1' });
    expect(await prisma.appointment.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'CONFIRMED', patientReply: 'CONFIRMED' });

    // Mesmo com as mensagens automáticas da clínica desligadas, o botão funciona.
    await admin.patch('/api/clinic').set(H).send({ remindersEnabled: false }).expect(200);
    expect((await admin.post(`/api/appointments/${id}/whatsapp/reminder`).set(H).expect(200)).body).toEqual({ sent: true });
    await admin.patch('/api/clinic').set(H).send({ remindersEnabled: true }).expect(200);

    // Sessão já começou (paciente atrasado): link e lembrete ainda saem; depois do término, não.
    const minute = 60_000;
    await prisma.appointment.update({ where: { id }, data: { startsAt: new Date(Date.now() - 10 * minute), endsAt: new Date(Date.now() + 40 * minute) } });
    expect((await admin.post(`/api/appointments/${id}/whatsapp/meeting-link`).set(H).expect(200)).body).toEqual({ sent: true });
    expect((await admin.post(`/api/appointments/${id}/whatsapp/reminder`).set(H).expect(200)).body).toEqual({ sent: true });
    await prisma.appointment.update({ where: { id }, data: { startsAt: new Date(Date.now() - 60 * minute), endsAt: new Date(Date.now() - 10 * minute) } });
    const ended = await admin.post(`/api/appointments/${id}/whatsapp/meeting-link`).set(H).expect(200);
    expect(ended.body).toMatchObject({ sent: false, reason: expect.stringContaining('já terminou') });

    // Sessão cancelada: não manda.
    await admin.patch(`/api/appointments/${id}`).set(H).send({ status: 'CANCELED' }).expect(200);
    await outbox.drain();
    const canceled = await admin.post(`/api/appointments/${id}/whatsapp/reminder`).set(H).expect(200);
    expect(canceled.body).toMatchObject({ sent: false, reason: expect.stringContaining('não está marcado') });
  });

  it('agendamento pelo site: o profissional recebe o aviso pelo WhatsApp do sistema', async () => {
    const server = () => request(app.getHttpServer());
    const slug = `zap-${unique}`;
    await admin.patch('/api/clinic').set(H).send({ slug, onlineBookingEnabled: true }).expect(200);
    const items = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startMinute: 8 * 60, endMinute: 18 * 60, slotMinutes: 60 }));
    await admin.put(`/api/users/${adminId}/availability`).set(H).send({ items }).expect(200);
    await admin.put(`/api/clinic/booking-options/${adminId}`).set(H).send({ price30Cents: null, price60Cents: 15000, whatsappPhone: '(11) 98888-7777' }).expect(200);

    const date = zonedParts(new Date(Date.now() + 3 * 24 * HOUR), TZ).ymd;
    const slots = (await server().get(`/api/public/booking/${slug}/slots`).query({ professionalId: adminId, date, minutes: '60' }).expect(200)).body as string[];
    const res = await server()
      .post(`/api/public/booking/${slug}/appointments`)
      .set(H)
      .send({ professionalId: adminId, startsAt: slots[0], minutes: 60, name: 'Joana Site', cpf: makeCpf(77), phone: '11966661234', consent: true, birthDate: '1990-05-20' })
      .expect(201);
    // O paciente não recebe mais o WhatsApp do profissional para avisar por conta própria.
    expect(res.body).not.toHaveProperty('professionalWhatsapp');
    const appt = await prisma.appointment.findFirstOrThrow({ where: { clinicId, startsAt: new Date(slots[0]) } });
    const notice = () => prisma.whatsAppMessage.findFirstOrThrow({ where: { appointmentId: appt.id, kind: 'PRO_NEW_BOOKING' } });

    // Espera uns minutos (quem paga na hora já costuma ter pago).
    await outbox.drain();
    expect((await notice()).status).toBe('PENDING');
    await prisma.whatsAppMessage.update({ where: { id: (await notice()).id }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
    await outbox.drain();
    const text = sent.find((m) => m.jid === '5511988887777@s.whatsapp.net')?.text ?? '';
    expect(text).toContain('Novo agendamento pelo site');
    expect(text).toContain('*Joana Site*');
    expect(text).toContain('Celular: (11) 96666-1234');
    expect(text).toContain('Pagamento: vai pagar depois.');
    expect(await notice()).toMatchObject({ status: 'SENT', jid: null });

    // O que o profissional responde não vira resposta de paciente.
    const before = sent.length;
    await outbox.handleInbound({ jids: ['5511988887777@s.whatsapp.net'], text: '2' });
    expect(sent.length).toBe(before);
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } })).status).toBe('SCHEDULED');
  });

  it('link do autoagendamento: vai para os pacientes escolhidos, com o profissional já escolhido', async () => {
    const quiet = await admin.post('/api/patients').set(H).send({ name: 'Sem Zap', phone: '(32) 98888-1111', consent: true, whatsappOptIn: false }).expect(201);
    const res = await admin
      .post('/api/booking-link/send')
      .set(H)
      .send({ patientIds: [patientId, quiet.body.id], professionalId: adminId })
      .expect(200);
    expect(res.body).toEqual({ queued: 1, skipped: [{ name: 'Sem Zap', reason: 'Não autorizou mensagens pelo WhatsApp' }] });

    expect(await outbox.drain()).toBe(1);
    expect(lastText()).toContain('Maria!');
    expect(lastText()).toContain(`/agendar/zap-${unique}?profissional=${adminId}`);

    // Mandar de novo logo em seguida: não repete.
    const again = await admin.post('/api/booking-link/send').set(H).send({ patientIds: [patientId] }).expect(200);
    expect(again.body).toEqual({ queued: 0, skipped: [{ name: 'Maria Teste', reason: 'Já recebeu o link nas últimas 12 horas' }] });

    // Agendamento online desligado: não manda.
    await admin.patch('/api/clinic').set(H).send({ onlineBookingEnabled: false }).expect(200);
    await admin.post('/api/booking-link/send').set(H).send({ patientIds: [patientId] }).expect(400);
    await admin.patch('/api/clinic').set(H).send({ onlineBookingEnabled: true }).expect(200);
  });

  it('painel da plataforma mostra o status e os números', async () => {
    const stats = await outbox.stats();
    expect(stats.sentToday).toBeGreaterThan(5);
    expect(stats.pending).toBe(0);
  });
});
