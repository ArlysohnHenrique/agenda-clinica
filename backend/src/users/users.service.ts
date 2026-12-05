import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UiTheme } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { hashPassword, verifyPassword } from '../auth/password';
import { AuthUser } from '../common/auth-user';
import { DemoService } from '../demo/demo.service';
import { PrismaService } from '../prisma/prisma.service';
import { ChangePasswordDto, CreateUserDto, UpdateUserDto } from './users.dto';
import { LimitsService } from '../billing/limits.service';

/** Campos que podem sair da API. Nunca inclui hash de senha ou dados de bloqueio. */
const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  specialty: true,
  specialties: true,
  color: true,
  active: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export type UserView = Prisma.UserGetPayload<{ select: typeof userSelect }>;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly demo: DemoService,
    private readonly limits: LimitsService,
  ) {}

  list(actor: AuthUser): Promise<UserView[]> {
    return this.prisma.user.findMany({
      where: { clinicId: actor.clinicId },
      select: userSelect,
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
  }

  async create(actor: AuthUser, dto: CreateUserDto): Promise<UserView> {
    // Na demo pública, um visitante poderia criar outro administrador e desativar a conta demo (tirando-a do ar).
    if (await this.demo.isDemoClinic(actor.clinicId)) throw new ForbiddenException('Na conta de demonstração não é possível adicionar nem alterar pessoas da equipe.');
    await this.limits.assertCanAddUser(actor.clinicId, dto.role);
    const { password, ...data } = dto;
    try {
      const user = await this.prisma.user.create({
        data: { ...data, clinicId: actor.clinicId, passwordHash: await hashPassword(password) },
        select: userSelect,
      });
      await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CREATE', entity: 'User', entityId: user.id });
      return user;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Já existe um usuário com este e-mail');
      }
      throw error;
    }
  }

  async update(actor: AuthUser, id: string, dto: UpdateUserDto): Promise<UserView> {
    await this.ensureInClinic(actor, id);
    if (await this.demo.isDemoClinic(actor.clinicId)) throw new ForbiddenException('Na conta de demonstração não é possível adicionar nem alterar pessoas da equipe.');

    // Evita que o administrador perca o próprio acesso por engano.
    if (id === actor.id && (dto.active === false || (dto.role && dto.role !== actor.role))) {
      throw new BadRequestException('Você não pode desativar nem alterar o papel da sua própria conta');
    }

    // Reativar ou mudar o papel ocupa uma vaga do plano naquele papel.
    if (dto.active === true || dto.role) {
      const current = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { role: true, active: true } });
      const role = dto.role ?? current.role;
      const active = dto.active ?? current.active;
      const becomesProfessional = (r: string) => r === 'ADMIN' || r === 'PROFESSIONAL';
      const changesSeat = !current.active || becomesProfessional(role) !== becomesProfessional(current.role);
      if (active && changesSeat) await this.limits.assertCanAddUser(actor.clinicId, role, id);
    }

    const user = await this.prisma.user.update({ where: { id }, data: dto, select: userSelect });
    if (dto.active === false) await this.auth.revokeAllSessions(id);
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE', entity: 'User', entityId: id });
    return user;
  }

  async updateBookingApproval(actor: AuthUser, enabled: boolean): Promise<void> {
    await this.prisma.user.update({ where: { id: actor.id }, data: { bookingNeedsApproval: enabled } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE_BOOKING_APPROVAL', entity: 'User', entityId: actor.id });
  }

  async updateNoticePhone(actor: AuthUser, whatsappPhone: string | null): Promise<void> {
    const current = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { whatsappPhone: true } });
    if (current.whatsappPhone === whatsappPhone) return;
    // Aparece para quem visita a página pública: na demo, fica como está.
    if (await this.demo.isDemoClinic(actor.clinicId)) {
      throw new ForbiddenException('Na conta de demonstração o WhatsApp dos avisos não pode ser alterado.');
    }
    await this.prisma.user.update({ where: { id: actor.id }, data: { whatsappPhone } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE_NOTICE_PHONE', entity: 'User', entityId: actor.id });
  }

  async updateTheme(actor: AuthUser, theme: UiTheme): Promise<void> {
    await this.prisma.user.update({ where: { id: actor.id }, data: { theme } });
  }

  async changeOwnPassword(actor: AuthUser, dto: ChangePasswordDto): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { passwordHash: true, email: true } });
    if (this.demo.isDemoEmail(user.email)) throw new ForbiddenException('Na conta de demonstração não é possível trocar a senha.');
    if (!(await verifyPassword(user.passwordHash, dto.currentPassword))) {
      throw new BadRequestException('Senha atual incorreta');
    }
    await this.prisma.user.update({ where: { id: actor.id }, data: { passwordHash: await hashPassword(dto.newPassword) } });
    // Encerra todas as sessões; o usuário fará login de novo com a nova senha.
    await this.auth.revokeAllSessions(actor.id);
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CHANGE_PASSWORD', entity: 'User', entityId: actor.id });
  }

  private async ensureInClinic(actor: AuthUser, id: string): Promise<void> {
    const exists = await this.prisma.user.count({ where: { id, clinicId: actor.clinicId } });
    if (!exists) throw new NotFoundException('Usuário não encontrado');
  }
}
