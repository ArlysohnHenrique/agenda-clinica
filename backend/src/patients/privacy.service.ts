import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AppointmentStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Direitos do titular (LGPD, art. 18): acesso/portabilidade (exportação) e eliminação (anonimização).
 *
 * Limite legal: a Lei 13.787/2018 (art. 6º) manda guardar o prontuário por no mínimo 20 anos
 * a partir do último registro. Por isso, paciente com registro clínico não pode ser anonimizado aqui.
 */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Todos os dados cadastrais, atendimentos e pagamentos do paciente, num JSON legível. */
  async export(actor: AuthUser, patientId: string) {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, clinicId: actor.clinicId },
      select: {
        name: true,
        cpf: true,
        birthDate: true,
        phone: true,
        email: true,
        notes: true,
        consentAt: true,
        whatsappOptIn: true,
        createdAt: true,
        clinic: { select: { name: true } },
        appointments: {
          select: { startsAt: true, endsAt: true, status: true, source: true, professional: { select: { name: true } } },
          orderBy: { startsAt: 'asc' },
        },
        financialEntries: {
          where: { canceledAt: null },
          select: { date: true, amountCents: true, method: true, category: true, description: true },
          orderBy: { date: 'asc' },
        },
        _count: { select: { clinicalRecords: true } },
      },
    });
    if (!patient) throw new NotFoundException('Paciente não encontrado');

    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'EXPORT', entity: 'Patient', entityId: patientId });
    const { clinic, _count, ...data } = patient;
    return {
      exportedAt: new Date(),
      controller: clinic.name,
      patient: data,
      clinicalRecords: {
        count: _count.clinicalRecords,
        note: 'O conteúdo do prontuário é entregue pelo profissional responsável, que tem acesso exclusivo a ele.',
      },
    };
  }

  async anonymize(actor: AuthUser, patientId: string): Promise<void> {
    const patient = await this.prisma.patient.findFirst({
      where: { id: patientId, clinicId: actor.clinicId, anonymizedAt: null },
      select: { _count: { select: { clinicalRecords: true } } },
    });
    if (!patient) throw new NotFoundException('Paciente não encontrado');
    if (patient._count.clinicalRecords > 0) {
      throw new ConflictException(
        'Este paciente tem prontuário, que por lei deve ser guardado por no mínimo 20 anos (Lei 13.787/2018). ' +
          'Os dados não podem ser eliminados agora.',
      );
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.patient.update({
        where: { id: patientId },
        data: {
          name: 'Paciente anonimizado',
          cpf: null,
          birthDate: null,
          phone: null,
          email: null,
          notes: null,
          consentAt: null,
          whatsappOptIn: false,
          anonymizedAt: now,
          archivedAt: now,
        },
      }),
      // Atendimentos futuros deixam de existir para o paciente.
      this.prisma.appointment.updateMany({
        where: { patientId, startsAt: { gt: now }, status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] } },
        data: { status: AppointmentStatus.CANCELED, notes: null },
      }),
      this.prisma.appointment.updateMany({ where: { patientId }, data: { notes: null } }),
      // A descrição livre dos lançamentos pode conter o nome ou outros dados do paciente.
      // Valor, data e forma de pagamento ficam (obrigação fiscal); só o texto livre é apagado.
      this.prisma.financialEntry.updateMany({ where: { patientId, clinicId: actor.clinicId }, data: { description: null } }),
    ]);
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'ANONYMIZE', entity: 'Patient', entityId: patientId });
  }
}
