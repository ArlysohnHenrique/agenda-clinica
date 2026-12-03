import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

const EXPIRED_SESSION_GRACE_DAYS = 30;

/**
 * Política de retenção (LGPD: guardar só o necessário), executada todo dia às 03:15.
 * - Sessões de login vencidas há mais de 30 dias são apagadas.
 * - Registros de auditoria mais antigos que AUDIT_RETENTION_DAYS são apagados.
 * Prontuários, atendimentos e lançamentos financeiros NÃO são apagados automaticamente.
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Cron('15 3 * * *')
  async applyRetention(): Promise<void> {
    try {
      const now = Date.now();
      const sessions = await this.prisma.session.deleteMany({
        where: { expiresAt: { lt: new Date(now - EXPIRED_SESSION_GRACE_DAYS * 86_400_000) } },
      });
      const auditDays = this.config.get('AUDIT_RETENTION_DAYS', { infer: true });
      const audits = await this.prisma.auditLog.deleteMany({ where: { createdAt: { lt: new Date(now - auditDays * 86_400_000) } } });
      this.logger.log(`Retenção aplicada: ${sessions.count} sessões e ${audits.count} registros de auditoria removidos`);
    } catch (error) {
      this.logger.error('Falha ao aplicar a política de retenção', error as Error);
    }
  }
}

