import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AppointmentSource, AppointmentStatus, Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { assertNotBlocked, assertNoOverlap, findBlock, hasOverlap, serializable } from '../common/scheduling';
import { syncPatientPackages } from '../patient-billing/packages';
import { PrismaService } from '../prisma/prisma.service';
import { WaOutboxService } from '../whatsapp/wa-outbox.service';
import { CreateWaitlistEntryDto } from './waitlist.dto';

const HOUR = 3_600_000;
/** Horário livre só é oferecido se ainda faltar pelo menos isso para começar (e no máximo 60 dias à frente). */
const MIN_LEAD_MS = 2 * HOUR;
const MAX_AHEAD_MS = 60 * 24 * HOUR;
/** Cancelamentos olhados a cada rodada (sessões canceladas há até 30 minutos). */
const LOOKBACK_MS = 30 * 60_000;
/** No máximo tantos avisos de horário livre por paciente por dia. */
const MAX_OFFERS_PER_DAY = 3;

export interface WaitlistEntryView {
  id: string;
  patient: { id: string; name: string; phone: string | null; whatsappOptIn: boolean };
  professional: { id: string; name: string };
  notes: string | null;
  createdAt: Date;
  lastOfferAt: Date | null;
}

const entryInclude = {
  patient: { select: { id: true, name: true, phone: true, whatsappOptIn: true } },
  professional: { select: { id: true, name: true } },
} satisfies Prisma.WaitlistEntryInclude;

/**
 * Lista de espera por profissional. Quando uma sessão dele é cancelada, todos da lista recebem o horário
 * pelo WhatsApp com o link pessoal; quem marcar primeiro fica com ele.
 */
@Injectable()
export class WaitlistService {
  private readonly logger = new Logger(WaitlistService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly whatsapp: WaOutboxService,
  ) {}

  async list(actor: AuthUser): Promise<WaitlistEntryView[]> {
    const rows = await this.prisma.waitlistEntry.findMany({
      where: { clinicId: actor.clinicId, removedAt: null, ...(actor.role === Role.PROFESSIONAL && { professionalId: actor.id }) },
      include: entryInclude,
      orderBy: { createdAt: 'asc' },
      take: 300,
    });
    return rows.map(({ id, patient, professional, notes, createdAt, lastOfferAt }) => ({ id, patient, professional, notes, createdAt, lastOfferAt }));
  }

  async add(actor: AuthUser, dto: CreateWaitlistEntryDto): Promise<WaitlistEntryView> {
    if (actor.role === Role.PROFESSIONAL && dto.professionalId !== actor.id) throw new ForbiddenException('Você só pode usar a sua própria lista de espera');
    const [patient, professional] = await Promise.all([
      this.prisma.patient.count({ where: { id: dto.patientId, clinicId: actor.clinicId, anonymizedAt: null, archivedAt: null } }),
      this.prisma.user.count({ where: { id: dto.professionalId, clinicId: actor.clinicId, active: true, role: { in: [Role.ADMIN, Role.PROFESSIONAL] } } }),
    ]);
    if (!patient) throw new BadRequestException('Paciente inválido');
    if (!professional) throw new BadRequestException('Profissional inválido');
    const exists = await this.prisma.waitlistEntry.count({ where: { patientId: dto.patientId, professionalId: dto.professionalId, removedAt: null } });
    if (exists) throw new ConflictException('Este paciente já está na lista de espera deste profissional');
    const row = await this.prisma.waitlistEntry.create({
      data: { clinicId: actor.clinicId, patientId: dto.patientId, professionalId: dto.professionalId, notes: dto.notes?.trim() || null },
      include: entryInclude,
    });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'ADD_WAITLIST', entity: 'Patient', entityId: dto.patientId });
    const { id, notes, createdAt, lastOfferAt } = row;
    return { id, patient: row.patient, professional: row.professional, notes, createdAt, lastOfferAt };
  }

  async remove(actor: AuthUser, id: string): Promise<void> {
    const row = await this.prisma.waitlistEntry.findFirst({ where: { id, clinicId: actor.clinicId, removedAt: null } });
    if (!row) throw new NotFoundException('Não está mais na lista de espera');
    if (actor.role === Role.PROFESSIONAL && row.professionalId !== actor.id) throw new ForbiddenException('Você só pode usar a sua própria lista de espera');
    await this.prisma.waitlistEntry.update({ where: { id }, data: { removedAt: new Date() } });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'REMOVE_WAITLIST', entity: 'Patient', entityId: row.patientId });
  }

  /** Sessões canceladas há pouco: o horário vai para a lista de espera do profissional. */
  @Cron('*/2 * * * *')
  async offerFreedSlots(now = new Date()): Promise<number> {
    let offered = 0;
    try {
      const canceled = await this.prisma.appointment.findMany({
        where: {
          status: AppointmentStatus.CANCELED,
          updatedAt: { gt: new Date(now.getTime() - LOOKBACK_MS) },
          startsAt: { gt: new Date(now.getTime() + MIN_LEAD_MS), lt: new Date(now.getTime() + MAX_AHEAD_MS) },
        },
        select: { id: true, clinicId: true, patientId: true, professionalId: true, startsAt: true, endsAt: true },
        take: 100,
      });
      for (const a of canceled) {
        if (await this.prisma.waitlistOffer.count({ where: { appointmentId: a.id } })) continue;
        const entries = await this.prisma.waitlistEntry.findMany({
          where: { professionalId: a.professionalId, removedAt: null, patientId: { not: a.patientId } },
          select: { id: true, patientId: true },
        });
        if (!entries.length) continue;
        // O horário já foi ocupado de novo ou caiu num bloqueio: não oferece.
        if ((await hasOverlap(this.prisma, a.professionalId, a.startsAt, a.endsAt)) || (await findBlock(this.prisma, a.clinicId, a.professionalId, a.startsAt, a.endsAt))) {
          continue;
        }
        try {
          await this.prisma.waitlistOffer.create({
            data: { clinicId: a.clinicId, professionalId: a.professionalId, appointmentId: a.id, startsAt: a.startsAt, endsAt: a.endsAt },
          });
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') continue; // outra rodada já ofereceu
          throw error;
        }
        // Quem já recebeu muitos avisos hoje fica de fora deste.
        const since = new Date(now.getTime() - 24 * HOUR);
        const counts = await this.prisma.whatsAppMessage.groupBy({
          by: ['patientId'],
          where: { kind: 'WAITLIST_OFFER', createdAt: { gt: since }, patientId: { in: entries.map((e) => e.patientId) } },
          _count: { _all: true },
        });
        const tooMany = new Set(counts.filter((c) => c._count._all >= MAX_OFFERS_PER_DAY).map((c) => c.patientId));
        const chosen = entries.filter((e) => !tooMany.has(e.patientId));
        await this.whatsapp.offerToWaitlist(
          a.id,
          chosen.map((e) => e.patientId),
        );
        await this.prisma.waitlistEntry.updateMany({ where: { id: { in: chosen.map((e) => e.id) } }, data: { lastOfferAt: now } });
        offered++;
      }
    } catch (error) {
      this.logger.warn(`Falha ao oferecer horários à lista de espera: ${(error as Error).message}`);
    }
    return offered;
  }

  /** Horários livres que este paciente pode pegar (está na lista de espera do profissional). */
  async openOffersFor(patientId: string, now = new Date()) {
    const entries = await this.prisma.waitlistEntry.findMany({ where: { patientId, removedAt: null }, select: { professionalId: true } });
    if (!entries.length) return [];
    const offers = await this.prisma.waitlistOffer.findMany({
      where: { professionalId: { in: entries.map((e) => e.professionalId) }, claimedAt: null, startsAt: { gt: new Date(now.getTime() + HOUR) } },
      orderBy: { startsAt: 'asc' },
      take: 20,
    });
    const free = [];
    for (const o of offers) {
      if (await hasOverlap(this.prisma, o.professionalId, o.startsAt, o.endsAt)) continue;
      if (await findBlock(this.prisma, o.clinicId, o.professionalId, o.startsAt, o.endsAt)) continue;
      free.push(o);
    }
    return free;
  }

  /** O paciente pegou o horário pelo link pessoal: quem chegar primeiro leva. Devolve a sessão criada. */
  async claim(patientId: string, offerId: string): Promise<string> {
    const now = new Date();
    const { id: appointmentId, clinicId } = await serializable(this.prisma, async (tx) => {
      const offer = await tx.waitlistOffer.findUnique({ where: { id: offerId } });
      const patient = await tx.patient.findUnique({ where: { id: patientId }, select: { clinicId: true, sessionPriceCents: true } });
      if (!offer || !patient || offer.clinicId !== patient.clinicId) throw new NotFoundException('Horário não encontrado');
      const entry = await tx.waitlistEntry.findFirst({ where: { patientId, professionalId: offer.professionalId, removedAt: null } });
      if (!entry) throw new NotFoundException('Horário não encontrado');
      if (offer.claimedAt || offer.startsAt.getTime() <= now.getTime() + HOUR) throw new ConflictException('Que pena: este horário já foi preenchido.');
      await assertNoOverlap(tx, offer.professionalId, offer.startsAt, offer.endsAt).catch(() => {
        throw new ConflictException('Que pena: este horário já foi preenchido.');
      });
      await assertNotBlocked(tx, offer.clinicId, offer.professionalId, offer.startsAt, offer.endsAt);
      const created = await tx.appointment.create({
        data: {
          clinicId: offer.clinicId,
          patientId,
          professionalId: offer.professionalId,
          startsAt: offer.startsAt,
          endsAt: offer.endsAt,
          source: AppointmentSource.ONLINE,
          priceCents: patient.sessionPriceCents,
          notes: 'Marcado pelo paciente a partir da lista de espera.',
        },
        select: { id: true },
      });
      await tx.waitlistOffer.update({ where: { id: offer.id }, data: { claimedAt: now, claimedById: created.id } });
      await tx.waitlistEntry.update({ where: { id: entry.id }, data: { removedAt: now, bookedAt: now } });
      return { id: created.id, clinicId: offer.clinicId };
    });
    await this.audit.log({ clinicId, action: 'WAITLIST_BOOKED', entity: 'Appointment', entityId: appointmentId });
    await syncPatientPackages(this.prisma, patientId);
    await this.whatsapp.onBooked(appointmentId);
    return appointmentId;
  }
}
