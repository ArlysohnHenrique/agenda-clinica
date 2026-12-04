import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators';
import { CreateWaitlistEntryDto } from './waitlist.dto';
import { WaitlistEntryView, WaitlistService } from './waitlist.service';

@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<WaitlistEntryView[]> {
    return this.waitlist.list(user);
  }

  @Post()
  add(@CurrentUser() user: AuthUser, @Body() dto: CreateWaitlistEntryDto): Promise<WaitlistEntryView> {
    return this.waitlist.add(user, dto);
  }

  @HttpCode(204)
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<void> {
    return this.waitlist.remove(user, id);
  }
}
