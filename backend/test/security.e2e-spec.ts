/**
 * Testes de ponta a ponta das regras de segurança, contra um PostgreSQL real.
 * Rodam no CI (GitHub Actions) com um banco descartável. Localmente:
 *   DATABASE_URL=<banco de TESTE> npm run test:e2e
 * ATENÇÃO: os testes criam dados. Nunca aponte para o banco de produção.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';

describe('segurança da API (e2e)', () => {
  let app: NestExpressApplication;
  let clinicA: ReturnType<typeof request.agent>;
  let clinicB: ReturnType<typeof request.agent>;
  let patientA: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    clinicA = request.agent(app.getHttpServer());
    clinicB = request.agent(app.getHttpServer());
    await clinicA
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica A', name: 'Admin A', email: `a-${unique}@teste.local`, password: PASSWORD })
      .expect(201)
      // Plano Clínica: os testes criam vários profissionais e recepção.
      .then((r) => app.get(PrismaService).clinic.update({ where: { id: r.body.clinic.id }, data: { plan: 'CLINIC', planExpiresAt: null } }));
    await clinicB
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica B', name: 'Admin B', email: `b-${unique}@teste.local`, password: PASSWORD })
      .expect(201);

    const res = await clinicA.post('/api/patients').set(H).send({ name: 'Paciente da Clínica A', consent: true }).expect(201);
    patientA = res.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('cada pessoa escolhe a aparência; valor inválido é recusado', async () => {
    expect((await clinicA.get('/api/auth/me').expect(200)).body.theme).toBe('CLASSIC');
    await clinicA.patch('/api/users/me/theme').set(H).send({ theme: 'SERENE' }).expect(204);
    await clinicA.patch('/api/users/me/theme').set(H).send({ theme: 'NEON' }).expect(400);
    expect((await clinicA.get('/api/auth/me').expect(200)).body.theme).toBe('SERENE');
    // A outra clínica não é afetada.
    expect((await clinicB.get('/api/auth/me').expect(200)).body.theme).toBe('CLASSIC');
  });

  it('o navegador não guarda cópia das respostas da API', async () => {
    const res = await clinicA.get('/api/patients').expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('exige login nas rotas privadas', async () => {
    await request(app.getHttpServer()).get('/api/patients').expect(401);
  });

  it('bloqueia alterações sem o cabeçalho anti-CSRF', async () => {
    await clinicA.post('/api/patients').send({ name: 'Sem cabeçalho' }).expect(403);
  });

  it('recusa campos não previstos', async () => {
    await clinicA.post('/api/patients').set(H).send({ name: 'Paciente', clinicId: 'outra' }).expect(400);
  });

  it('não deixa uma clínica ver pacientes de outra', async () => {
    await clinicB.get(`/api/patients/${patientA}`).expect(404);
    await clinicB.patch(`/api/patients/${patientA}`).set(H).send({ name: 'Invasor' }).expect(404);
    const list = await clinicB.get('/api/patients').expect(200);
    expect(list.body.items).toEqual([]);
  });

  it('dá a mesma resposta para e-mail inexistente e senha errada', async () => {
    const wrongPassword = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set(H)
      .send({ email: `a-${unique}@teste.local`, password: 'senhaErrada999' });
    const unknownEmail = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set(H)
      .send({ email: `ninguem-${unique}@teste.local`, password: 'senhaErrada999' });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
  });

  it('CPF de paciente arquivado: avisa e permite reativar o cadastro antigo', async () => {
    const cpf = '52998224725';
    const first = await clinicA.post('/api/patients').set(H).send({ name: 'Paciente Arquivado', cpf, consent: true }).expect(201);
    // CPF repetido de paciente ativo: mensagem simples, sem id.
    const active = await clinicA.post('/api/patients').set(H).send({ name: 'Outro', cpf, consent: true }).expect(409);
    expect(active.body.archivedPatientId).toBeUndefined();

    await clinicA.post(`/api/patients/${first.body.id}/archive`).set(H).expect(201);
    const again = await clinicA.post('/api/patients').set(H).send({ name: 'Paciente Novo', cpf, consent: true }).expect(409);
    expect(again.body.message).toContain('arquivado');
    expect(again.body.archivedPatientId).toBe(first.body.id);

    // Outra clínica pode cadastrar o mesmo CPF sem ver nada da primeira.
    const other = await clinicB.post('/api/patients').set(H).send({ name: 'Paciente B', cpf, consent: true }).expect(201);
    expect(other.body.id).not.toBe(first.body.id);

    await clinicA.post(`/api/patients/${first.body.id}/unarchive`).set(H).expect(201);
  });

  describe('prontuário', () => {
    let professional: ReturnType<typeof request.agent>;
    let receptionist: ReturnType<typeof request.agent>;

    beforeAll(async () => {
      const proEmail = `pro-${unique}@teste.local`;
      const recEmail = `rec-${unique}@teste.local`;
      await clinicA.post('/api/users').set(H).send({ name: 'Profissional', email: proEmail, role: 'PROFESSIONAL', password: PASSWORD }).expect(201);
      await clinicA.post('/api/users').set(H).send({ name: 'Recepção', email: recEmail, role: 'RECEPTIONIST', password: PASSWORD }).expect(201);

      professional = request.agent(app.getHttpServer());
      receptionist = request.agent(app.getHttpServer());
      await professional.post('/api/auth/login').set(H).send({ email: proEmail, password: PASSWORD }).expect(200);
      await receptionist.post('/api/auth/login').set(H).send({ email: recEmail, password: PASSWORD }).expect(200);

      await clinicA.post(`/api/patients/${patientA}/records`).set(H).send({ content: 'Registro sigiloso do administrador' }).expect(201);
    });

    it('cada profissional vê apenas os próprios registros', async () => {
      const own = await clinicA.get(`/api/patients/${patientA}/records`).expect(200);
      expect(own.body).toHaveLength(1);
      expect(own.body[0].content).toBe('Registro sigiloso do administrador');

      const other = await professional.get(`/api/patients/${patientA}/records`).expect(200);
      expect(other.body).toEqual([]);
    });

    it('cada registro tem um tipo (anamnese, evolução...); sem tipo, vira "outro registro"', async () => {
      await professional.post(`/api/patients/${patientA}/records`).set(H).send({ content: 'Anamnese do paciente', kind: 'ANAMNESIS' }).expect(201);
      await professional.post(`/api/patients/${patientA}/records`).set(H).send({ content: 'x', kind: 'PRESCRIPTION' }).expect(400);
      const mine = await professional.get(`/api/patients/${patientA}/records`).expect(200);
      expect(mine.body.map((r: { kind: string }) => r.kind)).toEqual(['ANAMNESIS']);
      const admin = await clinicA.get(`/api/patients/${patientA}/records`).expect(200);
      expect(admin.body[0].kind).toBe('NOTE');
    });

    it('a recepção não acessa o prontuário', async () => {
      await receptionist.get(`/api/patients/${patientA}/records`).expect(403);
      await receptionist.post(`/api/patients/${patientA}/records`).set(H).send({ content: 'x' }).expect(403);
    });

    it('outra clínica não acessa o prontuário', async () => {
      await clinicB.get(`/api/patients/${patientA}/records`).expect(404);
    });

    it('não permite anonimizar paciente com prontuário (guarda legal)', async () => {
      await clinicA.post(`/api/patients/${patientA}/anonymize`).set(H).expect(409);
    });

    it('a recepção vê os horários de atendimento (para a agenda), mas não altera; outra clínica não vê', async () => {
      const me = await clinicA.get('/api/auth/me').expect(200);
      const url = `/api/users/${me.body.id}/availability`;
      await receptionist.get(url).expect(200);
      await receptionist.put(url).set(H).send({ items: [] }).expect(403);
      await professional.put(url).set(H).send({ items: [] }).expect(403);
      await clinicB.get(url).expect(404);
    });

    it('o administrador corrige um lançamento; recepção e outra clínica não; cancelado não muda', async () => {
      const created = await clinicA
        .post('/api/finance/entries')
        .set(H)
        .send({ type: 'INCOME', amountCents: 15000, method: 'PIX', category: 'Consulta', date: '2026-12-01', patientId: patientA })
        .expect(201);
      const url = `/api/finance/entries/${created.body.id}`;

      const edited = await clinicA
        .patch(url)
        .set(H)
        .send({ amountCents: 18000, method: 'CASH', category: 'Sessão', description: 'Valor corrigido', date: '2026-12-02' })
        .expect(200);
      expect(edited.body).toMatchObject({ amountCents: 18000, method: 'CASH', category: 'Sessão', description: 'Valor corrigido', type: 'INCOME' });
      expect(edited.body.date).toMatch(/^2026-12-02/);
      expect(edited.body.patient.id).toBe(patientA);

      // Campos que não podem mudar são recusados.
      await clinicA.patch(url).set(H).send({ type: 'EXPENSE' }).expect(400);
      await receptionist.patch(url).set(H).send({ amountCents: 1 }).expect(403);
      await clinicB.patch(url).set(H).send({ amountCents: 1 }).expect(404);

      await clinicA.post(`${url}/cancel`).set(H).expect(201);
      const blocked = await clinicA.patch(url).set(H).send({ amountCents: 1 }).expect(400);
      expect(blocked.body.message).toContain('cancelado');
    });

    it('a recepção não registra despesas', async () => {
      await receptionist
        .post('/api/finance/entries')
        .set(H)
        .send({ type: 'EXPENSE', amountCents: 1000, method: 'PIX', category: 'Aluguel', date: '2026-12-01' })
        .expect(403);
    });
  });

  it('depois do logout, o token de acesso antigo deixa de valer', async () => {
    const agent = request.agent(app.getHttpServer());
    const login = await agent.post('/api/auth/login').set(H).send({ email: `b-${unique}@teste.local`, password: PASSWORD }).expect(200);
    const cookies = ([] as string[]).concat(login.headers['set-cookie'] ?? []);
    const accessCookie = cookies.find((c) => c.startsWith('access_token='))!.split(';')[0];

    await agent.post('/api/auth/logout').set(H).expect(204);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', accessCookie).expect(401);
  });
});
