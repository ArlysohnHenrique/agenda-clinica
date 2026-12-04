import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { Env } from '../config/env';
import { DemoService } from '../demo/demo.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateClinicDto } from './clinic.dto';

/** Endereços que não podem virar página de clínica. */
const RESERVED_SLUGS = new Set(['admin', 'api', 'login', 'cadastro', 'agendar', 'app', 'www', 'suporte']);

const clinicSelect = {
  id: true,
  name: true,
  timezone: true,
  slug: true,
  onlineBookingEnabled: true,
  remindersEnabled: true,
} satisfies Prisma.ClinicSelect;

export type ClinicView = Prisma.ClinicGetPayload<{ select: typeof clinicSelect }> & { whatsappConfigured: boolean };

@Injectable()
export class ClinicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    private readonly demo: DemoService,
  ) {}

  async get(actor: AuthUser): Promise<ClinicView> {
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: clinicSelect });
    return { ...clinic, whatsappConfigured: this.config.get('WHATSAPP_PROVIDER', { infer: true }) !== 'none' };
  }

  async update(actor: AuthUser, dto: UpdateClinicDto): Promise<ClinicView> {
    if (dto.slug && RESERVED_SLUGS.has(dto.slug)) throw new BadRequestException('Este endereço é reservado');

    const current = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { slug: true, name: true } });
    // Na demo pública, o nome e a página de agendamento ficam como estão (aparecem para quem visita a página).
    const changesPublicPage =
      (dto.name !== undefined && dto.name !== current.name) || (dto.slug !== undefined && dto.slug !== current.slug) || dto.onlineBookingEnabled === false;
    if (changesPublicPage && (await this.demo.isDemoClinic(actor.clinicId))) {
      throw new ForbiddenException('Na conta de demonstração o nome da clínica e a página de agendamento não podem ser alterados.');
    }
    const slug = dto.slug !== undefined ? dto.slug : current.slug;
    if (dto.onlineBookingEnabled && !slug) {
      throw new BadRequestException('Defina o endereço da página antes de ativar o agendamento online');
    }

    try {
      await this.prisma.clinic.update({
        where: { id: actor.clinicId },
        data: {
          name: dto.name,
          slug: dto.slug,
          onlineBookingEnabled: dto.slug === null ? false : dto.onlineBookingEnabled,
          remindersEnabled: dto.remindersEnabled,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Este endereço já está em uso por outra clínica');
      }
      throw error;
    }
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE', entity: 'Clinic', entityId: actor.clinicId });
    return this.get(actor);
  }
}
