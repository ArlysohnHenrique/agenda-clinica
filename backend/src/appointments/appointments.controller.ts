import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators';
import { CreateAppointmentDto, ListAppointmentsQuery, UpdateAppointmentDto } from './appointments.dto';
import { AppointmentsService, AppointmentView } from './appointments.service';

@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListAppointmentsQuery): Promise<AppointmentView[]> {
    return this.appointments.list(user, query);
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
}
