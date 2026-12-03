import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { randomToken, sha256Hex } from '../common/crypto';
import { FREE_SLOT_STATUSES } from '../common/scheduling';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { buildIcs } from './ics';

const PAST_DAYS = 30;
const FUTURE_DAYS = 180;
const TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;

/** Iniciais do paciente: o calendário sai do sistema (Google etc.), então levamos o mínimo de dados. */
function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + '.')
    .slice(0, 3)
    .join(' ');
}

/**
 * Link de calendário por profissional para assinar no Google Agenda, Outlook ou Apple.
 * O link funciona sem login, por isso: token longo e aleatório, só o hash fica no banco,
 * o evento não traz telefone nem nome completo, e o profissional pode revogar a qualquer momento.
 */
@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async status(actor: AuthUser): Promise<{ active: boolean }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { calendarTokenHash: true } });
    return { active: !!user.calendarTokenHash };
  }

  /** Gera (ou troca) o link. O endereço completo só é mostrado agora, uma única vez. */
  async rotate(actor: AuthUser): Promise<{ url: string }> {
    const token = randomToken(32);
    await this.prisma.user.update({ where: { id: actor.id }, data: { calendarTokenHash: sha256Hex(token) } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CALENDAR_FEED_CREATED', entity: 'User', entityId: actor.id });
    return { url: `${this.config.get('PUBLIC_API_URL', { infer: true })}/public/calendar/${token}.ics` };
  }

  async revoke(actor: AuthUser): Promise<void> {
    await this.prisma.user.update({ where: { id: actor.id }, data: { calendarTokenHash: null } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'CALENDAR_FEED_REVOKED', entity: 'User', entityId: actor.id });
  }

  async feed(token: string): Promise<string> {
    if (!TOKEN_REGEX.test(token)) throw new NotFoundException();
    const user = await this.prisma.user.findFirst({
      where: { calendarTokenHash: sha256Hex(token), active: true, role: { in: [Role.ADMIN, Role.PROFESSIONAL] } },
      select: { id: true, clinic: { select: { name: true } } },
    });
    if (!user) throw new NotFoundException();

    const now = Date.now();
    const appointments = await this.prisma.appointment.findMany({
      where: {
        professionalId: user.id,
        status: { notIn: FREE_SLOT_STATUSES },
        startsAt: { gte: new Date(now - PAST_DAYS * 86_400_000), lte: new Date(now + FUTURE_DAYS * 86_400_000) },
      },
      select: { id: true, startsAt: true, endsAt: true, updatedAt: true, patient: { select: { name: true } } },
      orderBy: { startsAt: 'asc' },
    });

    return buildIcs(
      user.clinic.name,
      appointments.map((a) => ({
        uid: `${a.id}@clinica`,
        start: a.startsAt,
        end: a.endsAt,
        updatedAt: a.updatedAt,
        summary: `Atendimento · ${initials(a.patient.name)}`,
      })),
    );
  }
}
