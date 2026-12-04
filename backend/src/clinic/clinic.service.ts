import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { Env } from '../config/env';
import { DemoService } from '../demo/demo.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateBookingOptionsDto, UpdateClinicDto } from './clinic.dto';
import { SettingsService } from '../settings/settings.service';
import { LimitsService } from '../billing/limits.service';

/** Endereços que não podem virar página de clínica. */
const RESERVED_SLUGS = new Set(['admin', 'api', 'login', 'cadastro', 'agendar', 'app', 'www', 'suporte']);

const clinicSelect = {
  id: true,
  name: true,
  timezone: true,
  slug: true,
  onlineBookingEnabled: true,
  remindersEnabled: true,
  waBooked: true,
  waReminder24h: true,
  waReminder2h: true,
  waCanceled: true,
  waBirthday: true,
} satisfies Prisma.ClinicSelect;

export type ClinicView = Prisma.ClinicGetPayload<{ select: typeof clinicSelect }> & {
  whatsappConfigured: boolean;
  /** WhatsApp próprio (QR Code): manda confirmação, lembretes 24h/2h, cancelamento e aniversário. Na Meta, só um lembrete. */
  whatsappMode: 'none' | 'meta' | 'baileys';
};

/** Valores (30 min e 1 hora) e WhatsApp de cada profissional no agendamento online. */
export interface BookingOptionsView {
  id: string;
  name: string;
  price30Cents: number | null;
  price60Cents: number | null;
  whatsappPhone: string | null;
  /** Aprova os pedidos do site antes de confirmar. */
  needsApproval: boolean;
}

const bookingOptionsSelect = {
  id: true,
  name: true,
  bookingPrice30Cents: true,
  bookingPrice60Cents: true,
  whatsappPhone: true,
  bookingNeedsApproval: true,
} satisfies Prisma.UserSelect;
type BookingOptionsRow = Prisma.UserGetPayload<{ select: typeof bookingOptionsSelect }>;
const toBookingOptions = (u: BookingOptionsRow): BookingOptionsView => ({
  id: u.id,
  name: u.name,
  price30Cents: u.bookingPrice30Cents,
  price60Cents: u.bookingPrice60Cents,
  whatsappPhone: u.whatsappPhone,
  needsApproval: u.bookingNeedsApproval,
});
const PROFESSIONAL_ROLES = [Role.ADMIN, Role.PROFESSIONAL];

@Injectable()
export class ClinicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    private readonly demo: DemoService,
    private readonly settings: SettingsService,
    private readonly limits: LimitsService,
  ) {}

  async get(actor: AuthUser): Promise<ClinicView> {
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: clinicSelect });
    const mode = this.settings.get('WHATSAPP_PROVIDER', { infer: true });
    return { ...clinic, whatsappConfigured: mode !== 'none', whatsappMode: mode };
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
    if (dto.remindersEnabled) await this.limits.assertReminders(actor.clinicId);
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
          waBooked: dto.waBooked,
          waReminder24h: dto.waReminder24h,
          waReminder2h: dto.waReminder2h,
          waCanceled: dto.waCanceled,
          waBirthday: dto.waBirthday,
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

  // ---------- agendamento online: valores e WhatsApp por profissional ----------

  async listBookingOptions(actor: AuthUser): Promise<BookingOptionsView[]> {
    const users = await this.prisma.user.findMany({
      where: { clinicId: actor.clinicId, active: true, role: { in: PROFESSIONAL_ROLES } },
      select: bookingOptionsSelect,
      orderBy: { name: 'asc' },
    });
    return users.map(toBookingOptions);
  }

  async updateBookingOptions(actor: AuthUser, userId: string, dto: UpdateBookingOptionsDto): Promise<BookingOptionsView> {
    const current = await this.prisma.user.findFirst({
      where: { id: userId, clinicId: actor.clinicId, active: true, role: { in: PROFESSIONAL_ROLES } },
      select: bookingOptionsSelect,
    });
    if (!current) throw new NotFoundException('Profissional não encontrado');
    const data = { bookingPrice30Cents: dto.price30Cents, bookingPrice60Cents: dto.price60Cents, whatsappPhone: dto.whatsappPhone };
    // Aparecem para quem visita a página pública: na demo, ficam como estão.
    const changed = (Object.keys(data) as (keyof typeof data)[]).some((k) => data[k] !== current[k]);
    if (changed && (await this.demo.isDemoClinic(actor.clinicId))) {
      throw new ForbiddenException('Na conta de demonstração os valores e o WhatsApp do agendamento online não podem ser alterados.');
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { ...data, ...(dto.needsApproval !== undefined && { bookingNeedsApproval: dto.needsApproval }) },
      select: bookingOptionsSelect,
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE_BOOKING_OPTIONS', entity: 'User', entityId: userId });
    return toBookingOptions(updated);
  }
}
