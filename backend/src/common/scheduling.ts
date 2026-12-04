import { ConflictException } from '@nestjs/common';
import { AppointmentStatus, Prisma, PrismaClient } from '@prisma/client';

export type Tx = Prisma.TransactionClient;

/** Status que não ocupam o horário na agenda. */
export const FREE_SLOT_STATUSES: AppointmentStatus[] = [AppointmentStatus.CANCELED, AppointmentStatus.NO_SHOW];
/** Sessões que ainda não valem como marcadas para cobrança e pacotes (canceladas e as que aguardam aprovação). */
export const NOT_BOOKED_STATUSES: AppointmentStatus[] = [AppointmentStatus.CANCELED, AppointmentStatus.PENDING];

/** Bloqueio de agenda (do profissional ou da clínica toda) que cruza o intervalo, ou null. */
export function findBlock(tx: Tx, clinicId: string, professionalId: string, startsAt: Date, endsAt: Date) {
  return tx.scheduleBlock.findFirst({
    where: { clinicId, OR: [{ professionalId }, { professionalId: null }], startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
    select: { reason: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: 'asc' },
  });
}

/** Lança conflito se a agenda estiver bloqueada (férias, feriado...) no intervalo. */
export async function assertNotBlocked(tx: Tx, clinicId: string, professionalId: string, startsAt: Date, endsAt: Date): Promise<void> {
  const block = await findBlock(tx, clinicId, professionalId, startsAt, endsAt);
  if (block) throw new ConflictException(`A agenda está bloqueada neste horário (${block.reason})`);
}

/** Intervalos ocupados de um profissional (sessões ativas e bloqueios), para calcular horários livres. */
export async function busyIntervals(tx: Tx, clinicId: string, professionalId: string, from: Date, to: Date): Promise<{ start: Date; end: Date }[]> {
  const [appointments, blocks] = await Promise.all([
    tx.appointment.findMany({
      where: { professionalId, status: { notIn: FREE_SLOT_STATUSES }, startsAt: { lt: to }, endsAt: { gt: from } },
      select: { startsAt: true, endsAt: true },
    }),
    tx.scheduleBlock.findMany({
      where: { clinicId, OR: [{ professionalId }, { professionalId: null }], startsAt: { lt: to }, endsAt: { gt: from } },
      select: { startsAt: true, endsAt: true },
    }),
  ]);
  return [...appointments, ...blocks].map((b) => ({ start: b.startsAt, end: b.endsAt }));
}

/** O profissional já tem atendimento ativo que se sobrepõe ao intervalo? */
export async function hasOverlap(tx: Tx, professionalId: string, startsAt: Date, endsAt: Date, ignoreId?: string): Promise<boolean> {
  const conflict = await tx.appointment.findFirst({
    where: {
      professionalId,
      status: { notIn: FREE_SLOT_STATUSES },
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
      ...(ignoreId && { id: { not: ignoreId } }),
    },
    select: { id: true },
  });
  return conflict !== null;
}

/** Lança conflito se o profissional já tiver atendimento ativo que se sobreponha ao intervalo. */
export async function assertNoOverlap(tx: Tx, professionalId: string, startsAt: Date, endsAt: Date, ignoreId?: string): Promise<void> {
  if (await hasOverlap(tx, professionalId, startsAt, endsAt, ignoreId)) {
    throw new ConflictException('O profissional já tem um atendimento neste horário');
  }
}

/**
 * Transação SERIALIZABLE: impede que duas pessoas marquem o mesmo horário ao mesmo tempo.
 * Se o banco detectar concorrência (P2034), devolvemos conflito para o usuário tentar de novo.
 */
export async function serializable<T>(prisma: PrismaClient, work: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      throw new ConflictException('O horário foi alterado por outra pessoa. Tente novamente.');
    }
    throw error;
  }
}
