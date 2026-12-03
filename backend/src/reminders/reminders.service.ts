import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppointmentStatus } from '@prisma/client';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { toInternationalBR, WhatsAppSender } from './whatsapp.sender';

const BATCH_SIZE = 50;

/**
 * Lembretes automáticos por WhatsApp, verificados a cada 10 minutos.
 * Só envia quando: a clínica ativou, o paciente autorizou (whatsappOptIn) e tem telefone.
 * Cada atendimento é "reservado" antes do envio, então duas instâncias da API não mandam em dobro.
 */
@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: WhatsAppSender,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async sendDueReminders(): Promise<void> {
    if (!this.sender.enabled || this.running) return;
    this.running = true;
    try {
      const now = new Date();
      const until = new Date(now.getTime() + this.config.get('REMINDER_HOURS_BEFORE', { infer: true }) * 3_600_000);

      const due = await this.prisma.appointment.findMany({
        where: {
          startsAt: { gt: now, lte: until },
          reminderSentAt: null,
          status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
          clinic: { remindersEnabled: true },
          patient: { whatsappOptIn: true, phone: { not: null }, anonymizedAt: null },
        },
        select: {
          id: true,
          startsAt: true,
          patient: { select: { name: true, phone: true } },
          clinic: { select: { name: true, timezone: true } },
        },
        orderBy: { startsAt: 'asc' },
        take: BATCH_SIZE,
      });

      for (const appointment of due) {
        const claimed = await this.prisma.appointment.updateMany({
          where: { id: appointment.id, reminderSentAt: null },
          data: { reminderSentAt: new Date(), reminderError: null },
        });
        if (!claimed.count) continue;

        const to = toInternationalBR(appointment.patient.phone ?? '');
        try {
          if (!to) throw new Error('Telefone inválido para WhatsApp');
          const when = formatParts(appointment.startsAt, appointment.clinic.timezone);
          await this.sender.send({
            to,
            params: [appointment.patient.name.split(' ')[0], when.date, when.time, appointment.clinic.name],
          });
        } catch (error) {
          await this.prisma.appointment.update({
            where: { id: appointment.id },
            data: { reminderError: (error as Error).message.slice(0, 255) },
          });
        }
      }
      if (due.length) this.logger.log(`Lembretes processados: ${due.length}`);
    } catch (error) {
      this.logger.error('Falha ao processar lembretes', error as Error);
    } finally {
      this.running = false;
    }
  }
}

function formatParts(date: Date, timeZone: string): { date: string; time: string } {
  return {
    date: new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: '2-digit' }).format(date),
    time: new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(date),
  };
}
