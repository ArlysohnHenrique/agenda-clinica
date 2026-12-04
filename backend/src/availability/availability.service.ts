import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { AvailabilityItemDto } from './availability.dto';
import { validateWindows } from './windows';

export type AvailabilityView = AvailabilityItemDto & { id: string };

/**
 * Horários semanais de atendimento. Toda a equipe da clínica vê (a agenda marca o que fica fora do horário);
 * cada um edita os seus e o administrador edita os de todos.
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthUser, userId: string): Promise<AvailabilityView[]> {
    await this.ensureAccess(actor, userId, 'read');
    return this.prisma.availability.findMany({
      where: { userId },
      select: { id: true, weekday: true, startMinute: true, endMinute: true, slotMinutes: true },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
    });
  }

  async replace(actor: AuthUser, userId: string, items: AvailabilityItemDto[]): Promise<AvailabilityView[]> {
    await this.ensureAccess(actor, userId, 'write');
    validateWindows(items);
    await this.prisma.$transaction([
      this.prisma.availability.deleteMany({ where: { userId } }),
      this.prisma.availability.createMany({ data: items.map((item) => ({ ...item, userId })) }),
    ]);
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE', entity: 'Availability', entityId: userId });
    return this.list(actor, userId);
  }

  private async ensureAccess(actor: AuthUser, userId: string, mode: 'read' | 'write'): Promise<void> {
    if (mode === 'write' && actor.role !== Role.ADMIN && actor.id !== userId) {
      throw new ForbiddenException('Você só pode alterar os seus próprios horários');
    }
    const target = await this.prisma.user.findFirst({
      where: { id: userId, clinicId: actor.clinicId, role: { in: [Role.ADMIN, Role.PROFESSIONAL] } },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('Profissional não encontrado');
  }
}
