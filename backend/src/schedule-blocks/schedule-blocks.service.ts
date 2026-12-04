import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AppointmentStatus, Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CreateScheduleBlockDto } from './schedule-blocks.dto';

const MAX_DAYS = 366;
const OPEN: AppointmentStatus[] = [AppointmentStatus.PENDING, AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED];

export interface ScheduleBlockView {
  id: string;
  startsAt: Date;
  endsAt: Date;
  reason: string;
  /** null: a clínica toda. */
  professional: { id: string; name: string } | null;
  /** Sessões que já estavam marcadas no período (a equipe decide se remarca). */
  affected: { id: string; startsAt: Date; patientName: string; professionalName: string }[];
}

/**
 * Bloqueios de agenda (férias, feriados, cursos). Tiram os horários do agendamento online e impedem marcar
 * sessões novas no período; as que já estavam marcadas continuam e aparecem na lista para a equipe remarcar.
 */
@Injectable()
export class ScheduleBlocksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthUser, from?: string): Promise<ScheduleBlockView[]> {
    const since = from ? new Date(from) : new Date();
    const blocks = await this.prisma.scheduleBlock.findMany({
      where: {
        clinicId: actor.clinicId,
        endsAt: { gt: since },
        // Profissional vê os próprios e os da clínica toda.
        ...(actor.role === Role.PROFESSIONAL && { OR: [{ professionalId: actor.id }, { professionalId: null }] }),
      },
      include: { professional: { select: { id: true, name: true } } },
      orderBy: { startsAt: 'asc' },
      take: 200,
    });
    return Promise.all(blocks.map((b) => this.view(actor, b)));
  }

  async create(actor: AuthUser, dto: CreateScheduleBlockDto): Promise<ScheduleBlockView> {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('O fim do bloqueio deve ser depois do início');
    if (endsAt.getTime() - startsAt.getTime() > MAX_DAYS * 86_400_000) throw new BadRequestException(`Bloqueie no máximo ${MAX_DAYS} dias de uma vez`);
    if (endsAt <= new Date()) throw new BadRequestException('Este período já passou');
    const professionalId = dto.professionalId ?? null;
    if (actor.role === Role.PROFESSIONAL && professionalId !== actor.id) {
      throw new ForbiddenException('Você só pode bloquear a sua própria agenda');
    }
    if (professionalId) {
      const exists = await this.prisma.user.count({
        where: { id: professionalId, clinicId: actor.clinicId, active: true, role: { in: [Role.ADMIN, Role.PROFESSIONAL] } },
      });
      if (!exists) throw new BadRequestException('Profissional inválido');
    }
    const block = await this.prisma.scheduleBlock.create({
      data: { clinicId: actor.clinicId, professionalId, startsAt, endsAt, reason: dto.reason.trim(), createdById: actor.id },
      include: { professional: { select: { id: true, name: true } } },
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE_SCHEDULE_BLOCK', entity: 'ScheduleBlock', entityId: block.id });
    return this.view(actor, block);
  }

  async remove(actor: AuthUser, id: string): Promise<void> {
    const block = await this.prisma.scheduleBlock.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!block) throw new NotFoundException('Bloqueio não encontrado');
    if (actor.role === Role.PROFESSIONAL && block.professionalId !== actor.id) {
      throw new ForbiddenException('Só a recepção ou o administrador removem bloqueios da clínica toda');
    }
    await this.prisma.scheduleBlock.delete({ where: { id } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'DELETE_SCHEDULE_BLOCK', entity: 'ScheduleBlock', entityId: id });
  }

  private async view(
    actor: AuthUser,
    block: Prisma.ScheduleBlockGetPayload<{ include: { professional: { select: { id: true; name: true } } } }>,
  ): Promise<ScheduleBlockView> {
    // Profissional vê só as próprias sessões afetadas (a agenda dos outros não é dele).
    const professionalId = actor.role === Role.PROFESSIONAL ? actor.id : (block.professionalId ?? undefined);
    const affected = await this.prisma.appointment.findMany({
      where: {
        clinicId: actor.clinicId,
        ...(professionalId && { professionalId }),
        status: { in: OPEN },
        startsAt: { lt: block.endsAt },
        endsAt: { gt: block.startsAt },
      },
      select: { id: true, startsAt: true, patient: { select: { name: true } }, professional: { select: { name: true } } },
      orderBy: { startsAt: 'asc' },
      take: 100,
    });
    return {
      id: block.id,
      startsAt: block.startsAt,
      endsAt: block.endsAt,
      reason: block.reason,
      professional: block.professional,
      affected: affected.map((a) => ({ id: a.id, startsAt: a.startsAt, patientName: a.patient.name, professionalName: a.professional.name })),
    };
  }
}
