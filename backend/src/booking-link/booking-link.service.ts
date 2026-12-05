import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { WaOutboxService } from '../whatsapp/wa-outbox.service';
import { SendBookingLinkDto } from './booking-link.dto';

/** Quem recebeu o link há pouco não recebe de novo (evita mandar duas vezes sem querer). */
const RESEND_AFTER_MS = 12 * 3_600_000;

export interface BookingLinkResult {
  /** Mensagens que entraram na fila (saem aos poucos, em alguns minutos). */
  queued: number;
  skipped: { name: string; reason: string }[];
}

/** Botão "Link do autoagendamento" da agenda: manda a página de agendamento para os pacientes escolhidos. */
@Injectable()
export class BookingLinkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly whatsapp: WaOutboxService,
  ) {}

  async send(actor: AuthUser, dto: SendBookingLinkDto): Promise<BookingLinkResult> {
    const now = new Date();
    const clinic = await this.prisma.clinic.findUniqueOrThrow({
      where: { id: actor.clinicId },
      select: { slug: true, onlineBookingEnabled: true, plan: true, planExpiresAt: true },
    });
    if (!clinic.onlineBookingEnabled || !clinic.slug) throw new BadRequestException('Ligue o agendamento online (Configurações > Agendamento online) para ter o link.');
    if (clinic.plan === 'FREE' || (clinic.planExpiresAt && clinic.planExpiresAt <= now)) {
      throw new BadRequestException('O envio pelo WhatsApp do sistema é dos planos pagos. Copie o link e mande por onde preferir.');
    }
    if (!this.whatsapp.active) throw new BadRequestException('O WhatsApp do sistema não está ligado. Copie o link e mande por onde preferir.');

    const professionalId = dto.professionalId ?? null;
    if (professionalId) {
      const pro = await this.prisma.user.findFirst({
        where: { id: professionalId, clinicId: actor.clinicId, active: true, role: { in: [Role.ADMIN, Role.PROFESSIONAL] } },
        select: { id: true },
      });
      if (!pro) throw new NotFoundException('Profissional não encontrado');
    }

    const ids = [...new Set(dto.patientIds)];
    const patients = await this.prisma.patient.findMany({
      where: { id: { in: ids }, clinicId: actor.clinicId },
      select: { id: true, name: true, phone: true, whatsappOptIn: true, archivedAt: true, anonymizedAt: true },
      orderBy: { name: 'asc' },
    });
    const recent = new Set(
      (
        await this.prisma.whatsAppMessage.findMany({
          where: { kind: 'BOOKING_LINK', patientId: { in: ids }, status: { in: ['PENDING', 'SENT'] }, createdAt: { gt: new Date(now.getTime() - RESEND_AFTER_MS) } },
          select: { patientId: true },
        })
      ).map((m) => m.patientId),
    );

    const skipped: BookingLinkResult['skipped'] = [];
    const send: string[] = [];
    for (const p of patients) {
      const reason =
        p.archivedAt || p.anonymizedAt
          ? 'Paciente arquivado'
          : !p.phone
            ? 'Sem celular cadastrado'
            : !p.whatsappOptIn
              ? 'Não autorizou mensagens pelo WhatsApp'
              : recent.has(p.id)
                ? 'Já recebeu o link nas últimas 12 horas'
                : null;
      if (reason) skipped.push({ name: p.name, reason });
      else send.push(p.id);
    }

    const queued = await this.whatsapp.queueBookingLinks(actor.clinicId, send, professionalId);
    if (queued) {
      await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'SEND_BOOKING_LINK', entity: 'Clinic', entityId: actor.clinicId });
    }
    return { queued, skipped };
  }
}
