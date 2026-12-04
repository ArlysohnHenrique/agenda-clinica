import { Prisma, PrismaClient } from '@prisma/client';
import { randomToken } from '../common/crypto';

type Db = PrismaClient | Prisma.TransactionClient;

/** Link pessoal do paciente: /paciente/<token>. */
export const portalUrl = (frontendUrl: string, token: string) => `${frontendUrl}/paciente/${token}`;

/** Devolve o token do link pessoal do paciente, criando um na primeira vez. */
export async function ensurePortalToken(db: Db, patientId: string): Promise<string> {
  const patient = await db.patient.findUniqueOrThrow({ where: { id: patientId }, select: { portalToken: true } });
  if (patient.portalToken) return patient.portalToken;
  const token = randomToken(32);
  // Dois pedidos ao mesmo tempo: só o primeiro grava; o outro lê o que ficou.
  const { count } = await db.patient.updateMany({ where: { id: patientId, portalToken: null }, data: { portalToken: token } });
  if (count) return token;
  return (await db.patient.findUniqueOrThrow({ where: { id: patientId }, select: { portalToken: true } })).portalToken!;
}
