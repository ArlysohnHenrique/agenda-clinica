import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { CreateEntryDto, ListEntriesQuery, SummaryQuery, UpdateEntryDto } from './finance.dto';
import { EntryView, FinanceService, ReceiptView } from './finance.service';
import { MonthlySummary } from './summary';

const uuid = new ParseUUIDPipe({ version: '4' });

@Roles(Role.ADMIN, Role.RECEPTIONIST)
@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('entries')
  list(@CurrentUser() user: AuthUser, @Query() query: ListEntriesQuery): Promise<EntryView[]> {
    return this.finance.list(user, query);
  }

  @Post('entries')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateEntryDto): Promise<EntryView> {
    return this.finance.create(user, dto);
  }

  @Roles(Role.ADMIN)
  @Patch('entries/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: UpdateEntryDto): Promise<EntryView> {
    return this.finance.update(user, id, dto);
  }

  @Roles(Role.ADMIN)
  @Post('entries/:id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<EntryView> {
    return this.finance.cancel(user, id);
  }

  @Get('entries/:id/receipt')
  receipt(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<ReceiptView> {
    return this.finance.receipt(user, id);
  }

  @Roles(Role.ADMIN)
  @Get('summary')
  summary(@CurrentUser() user: AuthUser, @Query() query: SummaryQuery): Promise<MonthlySummary> {
    return this.finance.summary(user, query.month);
  }
}
