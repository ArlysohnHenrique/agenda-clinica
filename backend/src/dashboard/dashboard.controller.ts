import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { AppointmentsSummaryQuery } from '../appointments/appointments.dto';
import { ActivityItem, DashboardFinance, DashboardMoney, DashboardService } from './dashboard.service';

/** Cartões do Painel que juntam informações de vários lugares. */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('activity')
  activity(@CurrentUser() user: AuthUser): Promise<ActivityItem[]> {
    return this.dashboard.activity(user);
  }

  /** Recebido e a receber no período do Painel (mesmos filtros dos números: from/to). */
  @Roles(Role.ADMIN, Role.RECEPTIONIST)
  @Get('money')
  money(@CurrentUser() user: AuthUser, @Query() query: AppointmentsSummaryQuery): Promise<DashboardMoney> {
    return this.dashboard.money(user, query.from, query.to);
  }

  @Roles(Role.ADMIN, Role.RECEPTIONIST)
  @Get('finance')
  finance(@CurrentUser() user: AuthUser): Promise<DashboardFinance> {
    return this.dashboard.finance(user);
  }
}
