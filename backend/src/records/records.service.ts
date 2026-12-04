import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RecordKind } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { decryptText, encryptText } from '../common/crypto';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRecordDto } from './records.dto';

export interface RecordView {
  id: string;
  kind: RecordKind;
  content: string;
  createdAt: Date;
  appointment: { id: string; startsAt: Date } | null;
}

/**
 * Prontuário eletrônico.
 * Regra de acesso: cada profissional lê e escreve apenas os registros que ELE criou.
 * Nem o administrador lê registros de outro profissional, e a recepção não tem acesso.
 * Registros são imutáveis: para corrigir, cria-se um novo registro.
 */
@Injectable()
export class RecordsService {
  private readonly key: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    const keyBase64: string = config.get('RECORDS_ENCRYPTION_KEY', { infer: true });
    this.key = Buffer.from(keyBase64, 'base64');
  }

  async list(actor: AuthUser, patientId: string): Promise<RecordView[]> {
    await this.ensurePatient(actor, patientId);
    const rows = await this.prisma.clinicalRecord.findMany({
      where: { clinicId: actor.clinicId, patientId, authorId: actor.id },
      select: { id: true, kind: true, contentEnc: true, createdAt: true, appointment: { select: { id: true, startsAt: true } } },
      orderBy: { createdAt: 'desc' },
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'VIEW', entity: 'ClinicalRecord', entityId: patientId });
    return rows.map(({ contentEnc, ...row }) => ({ ...row, content: decryptText(contentEnc, this.key) }));
  }

  async create(actor: AuthUser, patientId: string, dto: CreateRecordDto): Promise<RecordView> {
    await this.ensurePatient(actor, patientId);
    if (dto.appointmentId) {
      const appointment = await this.prisma.appointment.count({
        where: { id: dto.appointmentId, clinicId: actor.clinicId, patientId, professionalId: actor.id },
      });
      if (!appointment) throw new BadRequestException('Atendimento inválido para este registro');
    }

    const row = await this.prisma.clinicalRecord.create({
      data: {
        clinicId: actor.clinicId,
        patientId,
        authorId: actor.id,
        appointmentId: dto.appointmentId,
        kind: dto.kind ?? RecordKind.NOTE,
        contentEnc: encryptText(dto.content, this.key),
      },
      select: { id: true, kind: true, createdAt: true, appointment: { select: { id: true, startsAt: true } } },
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE', entity: 'ClinicalRecord', entityId: row.id });
    return { ...row, content: dto.content };
  }

  private async ensurePatient(actor: AuthUser, patientId: string): Promise<void> {
    const exists = await this.prisma.patient.count({ where: { id: patientId, clinicId: actor.clinicId, anonymizedAt: null } });
    if (!exists) throw new NotFoundException('Paciente não encontrado');
  }
}
