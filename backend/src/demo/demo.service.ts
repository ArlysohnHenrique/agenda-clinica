import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { AppointmentStatus, PaymentMethod, Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../auth/password';
import { encryptText } from '../common/crypto';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

const DEMO_SLUG = 'demo-bem-viver';
const PATIENT_NAMES = [
  'Ana Paula Ferreira', 'Bruno Carvalho', 'Carla Mendes', 'Diego Rocha', 'Eduarda Lima',
  'Felipe Andrade', 'Gabriela Nunes', 'Henrique Barros', 'Isabela Teixeira', 'João Pedro Alves',
];
const RECORD_TEXT =
  'Registro fictício de demonstração.\n\nTemas trabalhados: ansiedade em situações de trabalho.\nIntervenções: psicoeducação e técnicas de respiração.\nPróxima sessão: retomar o registro de pensamentos.';
const BRT_OFFSET_HOURS = 3; // America/Sao_Paulo (sem horário de verão)

/** Horário de Brasília `days` dias a partir de hoje. */
function brt(days: number, hour: number, minute = 0, now = new Date()): Date {
  const today = new Date(now.getTime() - BRT_OFFSET_HOURS * 3_600_000);
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, hour + BRT_OFFSET_HOURS, minute));
}

/** Dia da semana (0 = domingo) no horário de Brasília. */
function brtWeekday(date: Date): number {
  return new Date(date.getTime() - BRT_OFFSET_HOURS * 3_600_000).getUTCDay();
}

/** Data (sem hora) no horário de Brasília, para colunas @db.Date. */
function brtDate(date: Date): Date {
  const local = new Date(date.getTime() - BRT_OFFSET_HOURS * 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

/**
 * Demonstração pública (login divulgado no README).
 * - Toda madrugada apaga tudo o que os visitantes fizeram na clínica demo e recria os dados fictícios,
 *   com datas relativas ao dia (agenda das últimas e das próximas duas semanas).
 * - Diz se um usuário ou uma clínica é de demonstração, para bloquear ações perigosas.
 */
@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);
  private readonly recordsKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
    private readonly settings: SettingsService,
  ) {
    const keyBase64: string = config.get('RECORDS_ENCRYPTION_KEY', { infer: true });
    this.recordsKey = Buffer.from(keyBase64, 'base64');
  }

  /** Lida a cada uso: pode ser mudada pelo painel da plataforma. */
  private get demoEmails(): string[] {
    return this.settings.get('DEMO_EMAILS');
  }

  isDemoEmail(email: string): boolean {
    return this.demoEmails.includes(email.toLowerCase());
  }

  /** A clínica tem uma conta de demonstração? (vale para todos os usuários criados dentro dela) */
  async isDemoClinic(clinicId: string): Promise<boolean> {
    if (this.demoEmails.length === 0) return false;
    return (await this.prisma.user.count({ where: { clinicId, email: { in: this.demoEmails } } })) > 0;
  }

  @Cron('0 3 * * *', { timeZone: 'America/Sao_Paulo' })
  async resetAllScheduled(): Promise<void> {
    try {
      const count = await this.resetAll();
      if (count > 0) this.logger.log(`Demonstração recriada (${count} clínica(s))`);
    } catch (error) {
      this.logger.error('Falha ao recriar a demonstração', error as Error);
    }
  }

  /** Recria todas as clínicas de demonstração. A conta demo precisa já existir (criada pelo cadastro). */
  async resetAll(now = new Date()): Promise<number> {
    if (this.demoEmails.length === 0) return 0;
    const owners = await this.prisma.user.findMany({ where: { email: { in: this.demoEmails } }, select: { id: true, clinicId: true } });
    for (const owner of owners) await this.resetClinic(owner.id, owner.clinicId, now);
    return owners.length;
  }

  private async resetClinic(ownerId: string, clinicId: string, now: Date): Promise<void> {
    const randomPassword = await hashPassword(randomBytes(24).toString('base64url'));

    await this.prisma.$transaction(
      async (tx) => {
        // 1) Apaga tudo o que os visitantes criaram ou mudaram (ordem respeita as chaves estrangeiras).
        await tx.clinicalRecord.deleteMany({ where: { clinicId } });
        await tx.financialEntry.deleteMany({ where: { clinicId } });
        await tx.appointment.deleteMany({ where: { clinicId } });
        await tx.patient.deleteMany({ where: { clinicId } });
        await tx.auditLog.deleteMany({ where: { clinicId } });
        await tx.availability.deleteMany({ where: { user: { clinicId } } });
        await tx.user.deleteMany({ where: { clinicId, id: { not: ownerId } } });

        await this.resetClinicSettings(tx, clinicId);
        await tx.user.update({
          where: { id: ownerId },
          data: {
            name: 'Helena Duarte',
            role: 'ADMIN',
            active: true,
            specialty: 'Psicóloga clínica',
            specialties: ['Terapia cognitivo-comportamental', 'Ansiedade e depressão', 'Atendimento online'],
            color: '#4f46e5',
            failedLogins: 0,
            lockedUntil: null,
            calendarTokenHash: null,
            docName: 'Dra. Helena Duarte',
            councilType: 'CRP',
            councilNumber: '00/000000',
            councilState: null,
            rqe: null,
            docPhone: '(11) 0000-0000',
            docAddress: 'Endereço fictício, 123 - Demonstração',
            docCity: 'São Paulo',
            logoData: null,
            logoMime: null,
            signatureData: null,
            signatureMime: null,
            googleRefreshTokenEnc: null,
            googleEmail: null,
            googleConnectedAt: null,
            googleOAuthStateHash: null,
            googleOAuthStateExpiresAt: null,
          },
        });

        // 2) Equipe fictícia (senhas aleatórias: ninguém entra com essas contas).
        const rafael = await tx.user.create({
          data: {
            clinicId,
            name: 'Rafael Moreira',
            email: `rafael.${clinicId.slice(0, 8)}@agenda-clinica.demo`,
            role: 'PROFESSIONAL',
            specialty: 'Psicólogo',
            specialties: ['Terapia de casal', 'Orientação profissional'],
            color: '#0f766e',
            passwordHash: randomPassword,
          },
        });
        await tx.user.create({
          data: {
            clinicId,
            name: 'Camila Recepção',
            email: `recepcao.${clinicId.slice(0, 8)}@agenda-clinica.demo`,
            role: 'RECEPTIONIST',
            color: '#b45309',
            passwordHash: randomPassword,
          },
        });

        await tx.availability.createMany({
          data: [
            ...[1, 2, 3, 4, 5].flatMap((weekday) => [
              { userId: ownerId, weekday, startMinute: 8 * 60, endMinute: 12 * 60, slotMinutes: 50 },
              { userId: ownerId, weekday, startMinute: 14 * 60, endMinute: 18 * 60, slotMinutes: 50 },
            ]),
            ...[2, 4].map((weekday) => ({ userId: rafael.id, weekday, startMinute: 9 * 60, endMinute: 17 * 60, slotMinutes: 60 })),
          ],
        });

        // 3) Pacientes sem telefone, CPF ou e-mail: nenhum dado que possa ser de uma pessoa real.
        const patients = [];
        for (const name of PATIENT_NAMES) {
          patients.push(await tx.patient.create({ data: { clinicId, name, consentAt: now, notes: 'Paciente fictício (demonstração).' } }));
        }

        // 4) Agenda das últimas e das próximas duas semanas.
        const done: { id: string; patientId: string; professionalId: string; startsAt: Date; priceCents: number }[] = [];
        const slots: [number, string, boolean][] = [
          [9, ownerId, true],
          [10, ownerId, false],
          [14, ownerId, true],
          [15, ownerId, false],
          [11, rafael.id, false],
        ];
        for (let day = -14; day <= 14; day++) {
          const weekday = brtWeekday(brt(day, 12, 0, now));
          if (weekday === 0 || weekday === 6) continue;
          for (const [i, [hour, professionalId, videoCall]] of slots.entries()) {
            if ((day + i) % 3 === 0) continue; // agenda com folgas
            if (professionalId === rafael.id && weekday !== 2 && weekday !== 4) continue;
            const patient = patients[(((day + 20 + i * 3) % patients.length) + patients.length) % patients.length];
            const startsAt = brt(day, hour, 0, now);
            const priceCents = professionalId === ownerId ? 20000 : 18000;
            let status: AppointmentStatus = day > 2 ? 'SCHEDULED' : 'CONFIRMED';
            if (day < 0) status = (day + i) % 7 === 0 ? 'NO_SHOW' : (day + i) % 11 === 0 ? 'CANCELED' : 'COMPLETED';
            const appointment = await tx.appointment.create({
              data: { clinicId, patientId: patient.id, professionalId, startsAt, endsAt: new Date(startsAt.getTime() + 50 * 60_000), priceCents, videoCall, status },
            });
            if (status === 'COMPLETED') done.push({ id: appointment.id, patientId: patient.id, professionalId, startsAt, priceCents });
          }
        }

        // 5) Financeiro: recebimentos (alguns ainda em aberto) e despesas do mês.
        const methods: PaymentMethod[] = ['PIX', 'PIX', 'CREDIT_CARD', 'DEBIT_CARD', 'CASH'];
        await tx.financialEntry.createMany({
          data: [
            ...done
              .filter((_, i) => i % 5 !== 4)
              .map((a, i) => ({
                clinicId,
                type: 'INCOME' as const,
                amountCents: a.priceCents,
                method: methods[i % methods.length],
                category: 'Sessão',
                date: brtDate(a.startsAt),
                patientId: a.patientId,
                appointmentId: a.id,
                professionalId: a.professionalId,
                createdById: ownerId,
              })),
            ...([
              ['Aluguel', 250000, 'BANK_TRANSFER'],
              ['Internet e telefone', 18990, 'PIX'],
              ['Material de escritório', 9450, 'DEBIT_CARD'],
            ] as const).map(([category, amountCents, method]) => ({
              clinicId,
              type: 'EXPENSE' as const,
              amountCents,
              method,
              category,
              description: 'Despesa fictícia (demonstração)',
              date: brtDate(brt(-10, 12, 0, now)),
              createdById: ownerId,
            })),
          ],
        });

        // 6) Prontuário (criptografado como os registros reais).
        await tx.clinicalRecord.createMany({
          data: done
            .filter((a) => a.professionalId === ownerId)
            .slice(0, 4)
            .map((a) => ({ clinicId, patientId: a.patientId, authorId: ownerId, appointmentId: a.id, kind: 'EVOLUTION' as const, contentEnc: encryptText(RECORD_TEXT, this.recordsKey) })),
        });
      },
      { timeout: 60_000 },
    );
  }

  private async resetClinicSettings(tx: Prisma.TransactionClient, clinicId: string): Promise<void> {
    const base = { name: 'Clínica Bem Viver (demonstração)', timezone: 'America/Sao_Paulo', onlineBookingEnabled: true, remindersEnabled: false };
    // Se outra clínica tiver ficado com o endereço público, mantém o atual em vez de falhar a recriação.
    const taken = await tx.clinic.count({ where: { slug: DEMO_SLUG, id: { not: clinicId } } });
    await tx.clinic.update({ where: { id: clinicId }, data: taken ? base : { ...base, slug: DEMO_SLUG } });
  }
}
