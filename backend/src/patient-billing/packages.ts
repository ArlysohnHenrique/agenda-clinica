import { Prisma, PrismaClient } from '@prisma/client';
import { NOT_BOOKED_STATUSES } from '../common/scheduling';

type Db = PrismaClient | Prisma.TransactionClient;

/** Sessões marcadas até 1 dia antes de criar o pacote ainda entram nele. */
const LOOKBACK_MS = 24 * 3_600_000;

/** Sessão que ainda não foi paga de nenhum jeito (nem sozinha, nem na mensalidade). */
export const unpaidAppointment: Prisma.AppointmentWhereInput = {
  status: { notIn: NOT_BOOKED_STATUSES },
  financialEntries: { none: { type: 'INCOME', canceledAt: null } },
  paymentItems: { none: { payment: { status: { in: ['PENDING', 'PAID'] } } } },
  payments: { none: { status: 'PAID' } },
};

/**
 * Liga as sessões do paciente aos pacotes dele: cada sessão marcada (não cancelada) usa uma vaga, na ordem do horário.
 * Cancelou: a vaga volta (a sessão deixa de contar). Pacote com mais sessões que vagas (sessão "descancelada"):
 * as últimas saem dele. Só pacientes com cobrança por pacote recebem sessões novas.
 * Pode ser chamada a qualquer momento; não muda nada se já estiver em ordem.
 */
export async function syncPatientPackages(db: Db, patientId: string): Promise<void> {
  const patient = await db.patient.findUnique({ where: { id: patientId }, select: { billingMode: true } });
  if (!patient) return;
  const packages = await db.sessionPackage.findMany({
    where: { patientId, canceledAt: null },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      sessions: true,
      professionalId: true,
      createdAt: true,
      appointments: { where: { status: { notIn: NOT_BOOKED_STATUSES } }, select: { id: true }, orderBy: { startsAt: 'asc' } },
    },
  });

  for (const pkg of packages) {
    if (pkg.appointments.length > pkg.sessions) {
      const extra = pkg.appointments.slice(pkg.sessions).map((a) => a.id);
      await db.appointment.updateMany({ where: { id: { in: extra } }, data: { packageId: null } });
      pkg.appointments = pkg.appointments.slice(0, pkg.sessions);
    }
  }
  if (patient.billingMode !== 'PACKAGE') return;

  for (const pkg of packages) {
    const free = pkg.sessions - pkg.appointments.length;
    if (free <= 0) continue;
    const candidates = await db.appointment.findMany({
      where: {
        patientId,
        professionalId: pkg.professionalId,
        packageId: null,
        startsAt: { gte: new Date(pkg.createdAt.getTime() - LOOKBACK_MS) },
        ...unpaidAppointment,
      },
      orderBy: { startsAt: 'asc' },
      take: free,
      select: { id: true },
    });
    if (!candidates.length) continue;
    const ids = candidates.map((c) => c.id);
    await db.appointment.updateMany({ where: { id: { in: ids } }, data: { packageId: pkg.id } });
    // A cobrança avulsa que estava em aberto para essas sessões não vale mais (o pacote cobre).
    await db.payment.updateMany({ where: { appointmentId: { in: ids }, kind: 'SESSION', status: 'PENDING' }, data: { status: 'CANCELED' } });
  }
}
