import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators';
import { AppointmentsSummaryQuery, CreateAppointmentDto, CreateAppointmentSeriesDto, ListAppointmentsQuery, UpdateAppointmentDto } from './appointments.dto';
import { AppointmentsService, AppointmentsSummary, AppointmentView, DecisionResult, SeriesResult } from './appointments.service';
import type { SendNowResult } from '../whatsapp/wa-outbox.service';

@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListAppointmentsQuery): Promise<AppointmentView[]> {
    return this.appointments.list(user, query);
  }

  /** Números da tela Início (hoje, um mês ou desde sempre). */
  @Get('summary')
  summary(@CurrentUser() user: AuthUser, @Query() query: AppointmentsSummaryQuery): Promise<AppointmentsSummary> {
    return this.appointments.summary(user, query);
  }

  /** Pedidos do site aguardando aprovação. */
  @Get('pending')
  listPending(@CurrentUser() user: AuthUser): Promise<AppointmentView[]> {
    return this.appointments.listPending(user);
  }

  @Get('by-patient/:patientId')
  listForPatient(
    @CurrentUser() user: AuthUser,
    @Param('patientId', new ParseUUIDPipe({ version: '4' })) patientId: string,
  ): Promise<AppointmentView[]> {
    return this.appointments.listForPatient(user, patientId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAppointmentDto): Promise<AppointmentView> {
    return this.appointments.create(user, dto);
  }

  /** Marcação com "Repetir" (semanal, quinzenal ou mensal). */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('series')
  createSeries(@CurrentUser() user: AuthUser, @Body() dto: CreateAppointmentSeriesDto): Promise<SeriesResult> {
    return this.appointments.createSeries(user, dto);
  }

  /** Cancela este atendimento e os próximos da mesma repetição. */
  @Post(':id/cancel-following')
  cancelFollowing(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<{ canceled: number }> {
    return this.appointments.cancelFollowing(user, id);
  }

  /** Aprova o pedido feito pelo site (o paciente recebe a confirmação pelo WhatsApp). */
  @HttpCode(200)
  @Post(':id/approve')
  approve(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<DecisionResult> {
    return this.appointments.decide(user, id, true);
  }

  /** Recusa o pedido feito pelo site (o horário volta a ficar livre). */
  @HttpCode(200)
  @Post(':id/decline')
  decline(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<DecisionResult> {
    return this.appointments.decide(user, id, false);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateAppointmentDto,
  ): Promise<AppointmentView> {
    return this.appointments.update(user, id, dto);
  }

  /** Cria a sala do Google Meet exclusiva deste atendimento (ou devolve a que já existe). */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post(':id/meeting')
  createMeeting(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<{ meetingUrl: string }> {
    return this.appointments.createMeeting(user, id);
  }

  /** Envia o link da sala do Meet ao paciente pelo WhatsApp do sistema. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post(':id/whatsapp/meeting-link')
  sendMeetingLink(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<SendNowResult> {
    return this.appointments.sendWhatsApp(user, id, 'meeting-link');
  }

  /** Envia agora um lembrete da sessão (com as opções 1/2/3) pelo WhatsApp do sistema. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post(':id/whatsapp/reminder')
  sendReminder(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<SendNowResult> {
    return this.appointments.sendWhatsApp(user, id, 'reminder');
  }
}
