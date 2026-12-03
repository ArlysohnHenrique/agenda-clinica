/**
 * Dados profissionais dos documentos (nome, conselho, logo e assinatura), de ponta a ponta.
 * Roda contra um PostgreSQL de TESTE, como o security.e2e-spec.
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const unique = Date.now().toString(36);
const PASSWORD = 'senhaDeTeste123';

/** PNG 1x1 transparente. */
const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('perfil profissional dos documentos (e2e)', () => {
  let app: NestExpressApplication;
  let admin: ReturnType<typeof request.agent>;
  let reception: ReturnType<typeof request.agent>;
  let otherClinic: ReturnType<typeof request.agent>;
  let adminId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    admin = request.agent(app.getHttpServer());
    reception = request.agent(app.getHttpServer());
    otherClinic = request.agent(app.getHttpServer());

    const reg = await admin
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Clínica Perfil', name: 'Maria Silva', email: `perfil-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
    adminId = reg.body.id;

    const receptionEmail = `recepcao-${unique}@teste.local`;
    await admin.post('/api/users').set(H).send({ name: 'Recepção', email: receptionEmail, role: 'RECEPTIONIST', password: PASSWORD }).expect(201);
    await reception.post('/api/auth/login').set(H).send({ email: receptionEmail, password: PASSWORD }).expect(200);

    await otherClinic
      .post('/api/auth/register')
      .set(H)
      .send({ clinicName: 'Outra', name: 'Outro', email: `perfil-outra-${unique}@teste.local`, password: PASSWORD })
      .expect(201);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('salva nome, conselho e contato; texto vazio apaga o campo', async () => {
    const res = await admin
      .patch('/api/users/me/profile')
      .set(H)
      .send({ docName: 'Dra. Maria Silva', specialty: 'Psicóloga clínica', councilType: 'crp', councilNumber: '06/123456', councilState: 'SP', docCity: 'São Paulo', rqe: '' })
      .expect(200);
    expect(res.body).toMatchObject({ docName: 'Dra. Maria Silva', councilType: 'CRP', councilNumber: '06/123456', councilState: 'SP', rqe: null, logo: null });

    const withSpecialties = await admin
      .patch('/api/users/me/profile')
      .set(H)
      .send({ specialties: ['  TCC ', 'Ansiedade', '', 'TCC'] })
      .expect(200);
    expect(withSpecialties.body.specialties).toEqual(['TCC', 'Ansiedade']);
    await admin.patch('/api/users/me/profile').set(H).send({ specialties: Array.from({ length: 11 }, (_, i) => `Área ${i}`) }).expect(400);

    await admin.patch('/api/users/me/profile').set(H).send({ councilState: 'XX' }).expect(400);
    await admin.patch('/api/users/me/profile').set(H).send({ councilNumber: '<script>' }).expect(400);
  });

  it('aceita logo PNG de verdade e recusa SVG, arquivo disfarçado e tipo desconhecido', async () => {
    const ok = await admin.put('/api/users/me/images/logo').set(H).send({ dataUrl: PNG_1PX }).expect(200);
    expect(ok.body.logo).toBe(PNG_1PX);

    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}`;
    await admin.put('/api/users/me/images/logo').set(H).send({ dataUrl: svg }).expect(400);

    const fakePng = `data:image/png;base64,${Buffer.from('<html>nao sou png</html>').toString('base64')}`;
    await admin.put('/api/users/me/images/assinatura').set(H).send({ dataUrl: fakePng }).expect(400);

    await admin.put('/api/users/me/images/foto').set(H).send({ dataUrl: PNG_1PX }).expect(400);
  });

  it('aceita imagens de até 500 KB (acima do limite comum de 100 KB) e recusa maiores', async () => {
    const png = Buffer.from(PNG_1PX.split(',')[1], 'base64');
    const big = Buffer.concat([png, Buffer.alloc(400 * 1024)]);
    await admin.put('/api/users/me/images/assinatura').set(H).send({ dataUrl: `data:image/png;base64,${big.toString('base64')}` }).expect(200);

    const tooBig = Buffer.concat([png, Buffer.alloc(520 * 1024)]);
    await admin.put('/api/users/me/images/assinatura').set(H).send({ dataUrl: `data:image/png;base64,${tooBig.toString('base64')}` }).expect((res) => {
      expect([400, 413]).toContain(res.status);
    });

    const removed = await admin.delete('/api/users/me/images/assinatura').set(H).expect(200);
    expect(removed.body.signature).toBeNull();
    expect(removed.body.logo).toBe(PNG_1PX);
  });

  it('a recepção lê o perfil (para o recibo) mas não edita; outra clínica não enxerga', async () => {
    const read = await reception.get(`/api/users/${adminId}/profile`).expect(200);
    expect(read.body.docName).toBe('Dra. Maria Silva');

    await reception.patch('/api/users/me/profile').set(H).send({ docName: 'X' }).expect(403);
    await reception.put('/api/users/me/images/logo').set(H).send({ dataUrl: PNG_1PX }).expect(403);

    await otherClinic.get(`/api/users/${adminId}/profile`).expect(404);
  });
});
