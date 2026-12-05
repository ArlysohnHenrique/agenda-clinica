import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppointmentStatus, Role } from '@prisma/client';
import { hkdfSync } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { DemoService } from '../demo/demo.service';
import { decryptText, encryptText, randomToken, sha256Hex } from '../common/crypto';
import { sameState } from '../common/oauth-state-cookie';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildAuthUrl,
  createMeetEvent,
  deleteEvent,
  exchangeCode,
  FetchFn,
  GoogleApiError,
  GoogleOAuthConfig,
  refreshAccessToken,
  revokeToken,
  updateEventTimes,
} from './google.client';
import { LimitsService } from '../billing/limits.service';
import { SettingsService } from '../settings/settings.service';

/** Tempo para o profissional concluir o login no Google depois de clicar em "Conectar". */
const STATE_TTL_MS = 10 * 60_000;
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
/** Situações em que o atendimento não precisa mais de sala. */
const NO_ROOM_STATUSES: AppointmentStatus[] = [AppointmentStatus.CANCELED, AppointmentStatus.NO_SHOW];

export interface GoogleStatus {
  /** A clínica configurou as credenciais do Google no servidor. */
  configured: boolean;
  connected: boolean;
  email: string | null;
}

/** Estado do atendimento antes de uma alteração, para sincronizar o evento no Google. */
export interface AppointmentSnapshot {
  id: string;
  professionalId: string;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  videoCall: boolean;
  googleEventId: string | null;
}

/**
 * Integração com o Google: cada profissional conecta a própria conta e o sistema cria,
 * no Google Agenda dele, um evento com uma sala do Meet exclusiva para cada atendimento por videochamada.
 */
@Injectable()
export class GoogleService {
  private readonly logger = new Logger(GoogleService.name);
  private readonly tokenKey: Buffer;
  /** Substituível nos testes para simular o Google. */
  fetchFn: FetchFn = fetch;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    private readonly demo: DemoService,
    private readonly settings: SettingsService,
    private readonly limits: LimitsService,
  ) {
    // Chave própria para os tokens do Google, derivada da chave do prontuário (HKDF).
    const recordsKeyBase64: string = config.get('RECORDS_ENCRYPTION_KEY', { infer: true });
    this.tokenKey = Buffer.from(hkdfSync('sha256', Buffer.from(recordsKeyBase64, 'base64'), Buffer.alloc(0), 'google-refresh-token', 32));
  }

  get oauthConfig(): GoogleOAuthConfig | null {
    const clientId = this.settings.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = this.settings.get('GOOGLE_CLIENT_SECRET', { infer: true });
    if (!clientId || !clientSecret) return null;
    const redirectUri = this.settings.get('GOOGLE_REDIRECT_URI', { infer: true }) ?? `${this.config.get('PUBLIC_API_URL', { infer: true })}/google/callback`;
    return { clientId, clientSecret, redirectUri };
  }

  async status(actor: AuthUser): Promise<GoogleStatus> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { googleRefreshTokenEnc: true, googleEmail: true } });
    return { configured: !!this.oauthConfig, connected: !!user.googleRefreshTokenEnc, email: user.googleEmail };
  }

  // ---------- conexão da conta ----------

  /** Inicia a conexão: guarda o hash de um "state" aleatório e devolve o endereço de login do Google. */
  async startConnect(actor: AuthUser): Promise<{ url: string; state: string }> {
    const oauth = this.requireConfig();
    if (actor.role === Role.RECEPTIONIST) throw new ForbiddenException('Só profissionais conectam a conta Google');
    // Na demo pública (qualquer usuário da clínica demo), o Google de um visitante ficaria disponível para os próximos.
    if (await this.demo.isDemoClinic(actor.clinicId)) {
      throw new ForbiddenException('Na conta de demonstração não é possível conectar uma conta Google.');
    }

    const state = randomToken(32);
    const user = await this.prisma.user.update({
      where: { id: actor.id },
      data: { googleOAuthStateHash: sha256Hex(state), googleOAuthStateExpiresAt: new Date(Date.now() + STATE_TTL_MS) },
      select: { email: true },
    });
    return { url: buildAuthUrl(oauth, state, user.email), state };
  }

  /**
   * Retorno do login Google. Chega como navegação vinda do Google, então os cookies SameSite=Strict
   * não vêm junto: quem identifica o usuário é o "state" (aleatório, de uso único e com validade de 10 minutos).
   * Devolve o resultado para a tela Configurações > Google mostrar.
   */
  async handleCallback(query: { code?: string; state?: string; error?: string; cookieState?: string }): Promise<'conectado' | 'cancelado' | 'erro' | 'sem-permissao'> {
    const oauth = this.oauthConfig;
    if (!oauth || typeof query.state !== 'string' || query.state.length > 200) return 'erro';

    const stateHash = sha256Hex(query.state);
    const user = await this.prisma.user.findFirst({
      where: { googleOAuthStateHash: stateHash, googleOAuthStateExpiresAt: { gt: new Date() }, active: true },
      select: { id: true, clinicId: true },
    });
    // Uso único: o state é apagado antes de qualquer outra coisa.
    const { count } = await this.prisma.user.updateMany({
      where: { googleOAuthStateHash: stateHash },
      data: { googleOAuthStateHash: null, googleOAuthStateExpiresAt: null },
    });
    if (!user || count === 0) return 'erro';
    // Só conclui no mesmo navegador que clicou em "Conectar" (ver OAuthStateCookie).
    if (!sameState(query.state, query.cookieState)) return 'erro';
    if (query.error || typeof query.code !== 'string') return query.error === 'access_denied' ? 'cancelado' : 'erro';

    try {
      const tokens = await exchangeCode(oauth, query.code, this.fetchFn);
      if (!tokens.grantedScopes.includes(CALENDAR_SCOPE)) {
        await revokeToken(tokens.refreshToken, this.fetchFn);
        return 'sem-permissao';
      }
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleRefreshTokenEnc: encryptText(tokens.refreshToken, this.tokenKey),
          googleEmail: tokens.email,
          googleConnectedAt: new Date(),
        },
      });
      await this.audit.log({ clinicId: user.clinicId, userId: user.id, action: 'GOOGLE_CONNECTED', entity: 'User', entityId: user.id });
      return 'conectado';
    } catch (error) {
      this.logger.warn(`Falha ao concluir a conexão com o Google: ${(error as Error).message}`);
      return 'erro';
    }
  }

  async disconnect(actor: AuthUser): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { googleRefreshTokenEnc: true } });
    if (user.googleRefreshTokenEnc) {
      await revokeToken(this.decryptToken(user.googleRefreshTokenEnc), this.fetchFn);
    }
    await this.clearConnection(actor.id);
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'GOOGLE_DISCONNECTED', entity: 'User', entityId: actor.id });
  }

  // ---------- sala do Meet por atendimento ----------

  /** Cria (ou devolve, se já existir) a sala do Meet exclusiva do atendimento. */
  async ensureMeeting(actor: AuthUser, appointmentId: string): Promise<{ meetingUrl: string }> {
    this.requireConfig();
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, clinicId: actor.clinicId },
      select: {
        id: true,
        startsAt: true,
        endsAt: true,
        status: true,
        videoCall: true,
        meetingUrl: true,
        professional: { select: { id: true, name: true, googleRefreshTokenEnc: true } },
        clinic: { select: { name: true, timezone: true } },
        patient: { select: { name: true } },
      },
    });
    if (!appointment) throw new NotFoundException('Agendamento não encontrado');
    if (actor.role === Role.PROFESSIONAL && appointment.professional.id !== actor.id) {
      throw new ForbiddenException('Você só pode gerenciar a sua própria agenda');
    }
    if (!appointment.videoCall) throw new BadRequestException('Marque o atendimento como videochamada antes de criar a sala');
    if (NO_ROOM_STATUSES.includes(appointment.status)) throw new BadRequestException('Este atendimento está cancelado ou marcado como falta');
    if (appointment.meetingUrl) return { meetingUrl: appointment.meetingUrl };
    await this.limits.assertCanCreateMeeting(actor.clinicId);

    const { professional } = appointment;
    if (!professional.googleRefreshTokenEnc) {
      throw new BadRequestException(
        professional.id === actor.id
          ? 'Conecte sua conta Google em Configurações > Google para criar a sala do Meet'
          : `${professional.name} ainda não conectou a conta Google ao sistema`,
      );
    }

    const created = await this.callGoogle(professional.id, async (accessToken) =>
      createMeetEvent(
        accessToken,
        {
          requestId: appointment.id,
          // Só as iniciais do paciente vão para o Google (mínimo de dados fora do sistema).
          summary: `Atendimento online · ${initials(appointment.patient.name)}`,
          description: `Atendimento por videochamada agendado em ${appointment.clinic.name}.`,
          start: appointment.startsAt,
          end: appointment.endsAt,
          timeZone: appointment.clinic.timezone,
        },
        this.fetchFn,
      ),
    );

    // Dois cliques ao mesmo tempo: só um grava; o evento sobrando é apagado.
    const { count } = await this.prisma.appointment.updateMany({
      where: { id: appointment.id, meetingUrl: null },
      data: { meetingUrl: created.meetingUrl, googleEventId: created.eventId },
    });
    if (count === 0) {
      await this.callGoogle(professional.id, (token) => deleteEvent(token, created.eventId, this.fetchFn)).catch(() => undefined);
      const current = await this.prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id }, select: { meetingUrl: true } });
      return { meetingUrl: current.meetingUrl ?? created.meetingUrl };
    }

    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'MEETING_CREATED', entity: 'Appointment', entityId: appointment.id });
    return { meetingUrl: created.meetingUrl };
  }

  /**
   * Depois de alterar um atendimento, mantém o evento do Google coerente:
   * - cancelado, falta, deixou de ser videochamada ou mudou de profissional: apaga o evento e o link;
   * - remarcado: atualiza o horário do evento (o link continua o mesmo).
   * Falhas no Google não impedem a alteração do atendimento: ficam registradas no log.
   */
  async syncAfterUpdate(before: AppointmentSnapshot): Promise<void> {
    if (!before.googleEventId || !this.oauthConfig) return;
    const after = await this.prisma.appointment.findUnique({
      where: { id: before.id },
      select: { professionalId: true, startsAt: true, endsAt: true, status: true, videoCall: true, clinic: { select: { timezone: true } } },
    });
    if (!after) return;

    const removeRoom = !after.videoCall || NO_ROOM_STATUSES.includes(after.status) || after.professionalId !== before.professionalId;
    try {
      if (removeRoom) {
        await this.prisma.appointment.update({ where: { id: before.id }, data: { meetingUrl: null, googleEventId: null } });
        await this.callGoogle(before.professionalId, (token) => deleteEvent(token, before.googleEventId!, this.fetchFn));
      } else if (after.startsAt.getTime() !== before.startsAt.getTime() || after.endsAt.getTime() !== before.endsAt.getTime()) {
        await this.callGoogle(before.professionalId, (token) =>
          updateEventTimes(token, before.googleEventId!, { start: after.startsAt, end: after.endsAt, timeZone: after.clinic.timezone }, this.fetchFn),
        );
      }
    } catch (error) {
      this.logger.warn(`Não foi possível atualizar o evento do Google do atendimento ${before.id}: ${(error as Error).message}`);
    }
  }

  // ---------- auxiliares ----------

  /** Executa uma chamada ao Google com um token de acesso novo do profissional. */
  private async callGoogle<T>(professionalId: string, work: (accessToken: string) => Promise<T>): Promise<T> {
    const oauth = this.requireConfig();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: professionalId }, select: { googleRefreshTokenEnc: true, name: true } });
    if (!user.googleRefreshTokenEnc) throw new BadRequestException(`${user.name} não está com a conta Google conectada`);
    try {
      const accessToken = await refreshAccessToken(oauth, this.decryptToken(user.googleRefreshTokenEnc), this.fetchFn);
      return await work(accessToken);
    } catch (error) {
      if (error instanceof GoogleApiError) {
        // Autorização revogada/expirada: marca como desconectado para a tela pedir nova conexão.
        if (error.needsReconnect) await this.clearConnection(professionalId);
        throw error.status >= 500 ? new ServiceUnavailableException(error.message) : new BadRequestException(error.message);
      }
      if (error instanceof TypeError) throw new ServiceUnavailableException('Não foi possível falar com o Google agora. Tente de novo em instantes.');
      throw error;
    }
  }

  private async clearConnection(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { googleRefreshTokenEnc: null, googleEmail: null, googleConnectedAt: null, googleOAuthStateHash: null, googleOAuthStateExpiresAt: null },
    });
  }

  private requireConfig(): GoogleOAuthConfig {
    const oauth = this.oauthConfig;
    if (!oauth) throw new BadRequestException('A integração com o Google ainda não foi configurada pela clínica');
    return oauth;
  }

  private decryptToken(enc: string): string {
    return decryptText(enc, this.tokenKey);
  }
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + '.')
    .slice(0, 3)
    .join(' ');
}
