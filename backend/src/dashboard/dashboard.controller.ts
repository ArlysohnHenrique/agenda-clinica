import { Controller, Get } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { ActivityItem, DashboardFinance, DashboardService } from './dashboard.service';

/** Cartões do Painel que juntam informações de vários lugares. */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('activity')
  activity(@CurrentUser() user: AuthUser): Promise<ActivityItem[]> {
    return this.dashboard.activity(user);
  }

  @Roles(Role.ADMIN, Role.RECEPTIONIST)
  @Get('finance')
  finance(@CurrentUser() user: AuthUser): Promise<DashboardFinance> {
    return this.dashboard.finance(user);
  }
}
