import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators';
import { CreateScheduleBlockDto, ListScheduleBlocksQuery } from './schedule-blocks.dto';
import { ScheduleBlocksService, ScheduleBlockView } from './schedule-blocks.service';

@Controller('schedule-blocks')
export class ScheduleBlocksController {
  constructor(private readonly blocks: ScheduleBlocksService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListScheduleBlocksQuery): Promise<ScheduleBlockView[]> {
    return this.blocks.list(user, query.from);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateScheduleBlockDto): Promise<ScheduleBlockView> {
    return this.blocks.create(user, dto);
  }

  @HttpCode(204)
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<void> {
    return this.blocks.remove(user, id);
  }
}
