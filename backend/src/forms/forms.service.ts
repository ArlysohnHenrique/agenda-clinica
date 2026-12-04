import { BadRequestException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FormKind, FormStatus, RecordKind, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { decryptText, encryptText, randomToken } from '../common/crypto';
import { zonedParts } from '../common/timezone';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { SendNowResult, WaOutboxService } from '../whatsapp/wa-outbox.service';
import { Answers, FORM_DEFS, FormResult, Question, recordText, scoreAnswers, validateAnswers } from './form-defs';

/** O link vale 14 dias. */
const LINK_DAYS = 14;

export interface FormRequestView {
  id: string;
  kind: FormKind;
  title: string;
  status: FormStatus | 'EXPIRED';
  createdAt: Date;
  answeredAt: Date | null;
  expiresAt: Date;
  /** Link para o paciente (só enquanto está aguardando resposta). */
  url: string | null;
  result: FormResult | null;
  whatsapp?: SendNowResult;
}

/** O que a página pública /formulario/<token> mostra (sem dados sensíveis). */
export interface PublicFormView {
  clinicName: string;
  professionalName: string;
  patientFirstName: string;
  kind: FormKind;
  title: string;
  intro: string;
  questions: Question[];
  status: 'PENDING' | 'ANSWERED' | 'EXPIRED';
}

/**
 * Formulários que o paciente responde por link: ficha de anamnese, PHQ-9 e GAD-7.
 * Mesma regra do prontuário: só o profissional que enviou vê o formulário e as respostas
 * (nem o administrador vê os de outro profissional; a recepção não tem acesso).
 * As respostas viram um registro do prontuário desse profissional, criptografado.
 */
@Injectable()
export class FormsService {
  private readonly key: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly whatsapp: WaOutboxService,
    private readonly config: ConfigService<Env, true>,
  ) {
    const keyBase64: string = config.get('RECORDS_ENCRYPTION_KEY', { infer: true });
    this.key = Buffer.from(keyBase64, 'base64');
  }

  async list(actor: AuthUser, patientId: string): Promise<FormRequestView[]> {
    await this.ensurePatient(actor, patientId);
    const rows = await this.prisma.formRequest.findMany({
      where: { clinicId: actor.clinicId, patientId, professionalId: actor.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => this.view(r));
  }

  async create(actor: AuthUser, patientId: string, kind: FormKind, sendWhatsApp: boolean): Promise<FormRequestView> {
    await this.ensurePatient(actor, patientId);
    if (actor.role !== Role.PROFESSIONAL && actor.role !== Role.ADMIN) throw new ForbiddenException();
    const row = await this.prisma.formRequest.create({
      data: {
        clinicId: actor.clinicId,
        patientId,
        professionalId: actor.id,
        kind,
        token: randomToken(32),
        expiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000),
      },
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE_FORM', entity: 'Patient', entityId: patientId });
    const view = this.view(row);
    return sendWhatsApp ? { ...view, whatsapp: await this.send(actor, row.id) } : view;
  }

  /** Manda (de novo) o link pelo WhatsApp do sistema. */
  async resend(actor: AuthUser, id: string): Promise<FormRequestView> {
    const row = await this.findOwn(actor, id);
    if (row.status !== 'PENDING' || row.expiresAt <= new Date()) throw new BadRequestException('Este formulário não está mais aguardando resposta.');
    return { ...this.view(row), whatsapp: await this.send(actor, id) };
  }

  async cancel(actor: AuthUser, id: string): Promise<void> {
    const row = await this.findOwn(actor, id);
    if (row.status !== 'PENDING') throw new BadRequestException('Só dá para cancelar formulário que ainda não foi respondido.');
    await this.prisma.formRequest.update({ where: { id }, data: { status: 'CANCELED' } });
  }

  // ---------- página do paciente ----------

  async getPublic(token: string): Promise<PublicFormView> {
    const row = await this.findByToken(token);
    const def = FORM_DEFS[row.kind];
    const status = row.status === 'ANSWERED' ? 'ANSWERED' : row.status === 'CANCELED' || row.expiresAt <= new Date() ? 'EXPIRED' : 'PENDING';
    return {
      clinicName: row.clinic.name,
      professionalName: row.professional.docName ?? row.professional.name,
      patientFirstName: row.patient.name.trim().split(/\s+/)[0],
      kind: row.kind,
      title: def.title,
      intro: def.intro,
      questions: status === 'PENDING' ? def.questions : [],
      status,
    };
  }

  /** O paciente enviou: confere, calcula a pontuação e grava no prontuário do profissional. Responde uma vez só. */
  async answer(token: string, answers: Answers): Promise<{ risk: boolean }> {
    const row = await this.findByToken(token);
    if (row.status === 'ANSWERED') throw new BadRequestException('Este formulário já foi respondido. Obrigado!');
    if (row.status === 'CANCELED' || row.expiresAt <= new Date()) throw new GoneException('Este link expirou. Peça um novo ao profissional.');
    if (row.patient.anonymizedAt) throw new GoneException('Este link não vale mais.');
    const def = FORM_DEFS[row.kind];
    const error = validateAnswers(def, answers);
    if (error) throw new BadRequestException(error);

    const result = scoreAnswers(def, answers);
    const now = new Date();
    const local = zonedParts(now, row.clinic.timezone);
    const when = `${local.ymd.split('-').reverse().join('/')} às ${String(Math.floor(local.minuteOfDay / 60)).padStart(2, '0')}:${String(local.minuteOfDay % 60).padStart(2, '0')}`;
    const content = recordText(def, answers, result, when);

    const saved = await this.prisma.$transaction(async (tx) => {
      // Só a primeira resposta vale (dois envios ao mesmo tempo não duplicam o registro).
      const { count } = await tx.formRequest.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'ANSWERED', answeredAt: now } });
      if (!count) return false;
      const record = await tx.clinicalRecord.create({
        data: {
          clinicId: row.clinicId,
          patientId: row.patientId,
          authorId: row.professionalId,
          kind: row.kind === 'ANAMNESIS' ? RecordKind.ANAMNESIS : RecordKind.ASSESSMENT,
          contentEnc: encryptText(content, this.key),
        },
      });
      await tx.formRequest.update({ where: { id: row.id }, data: { recordId: record.id, resultEnc: encryptText(JSON.stringify(result), this.key) } });
      return true;
    });
    if (!saved) throw new BadRequestException('Este formulário já foi respondido. Obrigado!');
    await this.audit.log({ clinicId: row.clinicId, userId: null, action: 'FORM_ANSWERED', entity: 'Patient', entityId: row.patientId });
    return { risk: result.risk };
  }

  // ---------- auxiliares ----------

  private async send(actor: AuthUser, id: string): Promise<SendNowResult> {
    const result = await this.whatsapp.sendForm(id);
    if (result.sent) await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'WHATSAPP_FORM_SENT', entity: 'FormRequest', entityId: id });
    return result;
  }

  private view(row: { id: string; kind: FormKind; status: FormStatus; token: string; createdAt: Date; answeredAt: Date | null; expiresAt: Date; resultEnc: string | null }): FormRequestView {
    const expired = row.status === 'PENDING' && row.expiresAt <= new Date();
    return {
      id: row.id,
      kind: row.kind,
      title: FORM_DEFS[row.kind].title,
      status: expired ? 'EXPIRED' : row.status,
      createdAt: row.createdAt,
      answeredAt: row.answeredAt,
      expiresAt: row.expiresAt,
      url: row.status === 'PENDING' && !expired ? `${this.config.get('FRONTEND_URL', { infer: true })}/formulario/${row.token}` : null,
      result: row.resultEnc ? (JSON.parse(decryptText(row.resultEnc, this.key)) as FormResult) : null,
    };
  }

  private async findOwn(actor: AuthUser, id: string) {
    const row = await this.prisma.formRequest.findFirst({ where: { id, clinicId: actor.clinicId, professionalId: actor.id } });
    if (!row) throw new NotFoundException('Formulário não encontrado');
    return row;
  }

  private async findByToken(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException('Formulário não encontrado');
    const row = await this.prisma.formRequest.findUnique({
      where: { token },
      include: {
        clinic: { select: { name: true, timezone: true } },
        patient: { select: { name: true, anonymizedAt: true } },
        professional: { select: { name: true, docName: true } },
      },
    });
    if (!row) throw new NotFoundException('Formulário não encontrado');
    return row;
  }

  private async ensurePatient(actor: AuthUser, patientId: string): Promise<void> {
    const exists = await this.prisma.patient.count({ where: { id: patientId, clinicId: actor.clinicId, anonymizedAt: null } });
    if (!exists) throw new NotFoundException('Paciente não encontrado');
  }
}
