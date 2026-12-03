import { Controller, Delete, Get, Header, HttpCode, HttpStatus, NotFoundException, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Public, Roles } from '../common/decorators';
import { CalendarService } from './calendar.service';

@Roles(Role.ADMIN, Role.PROFESSIONAL)
@Controller('users/me/calendar-feed')
export class CalendarSettingsController {
  constructor(private readonly calendar: CalendarService) {}

  @Get()
  status(@CurrentUser() user: AuthUser): Promise<{ active: boolean }> {
    return this.calendar.status(user);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  rotate(@CurrentUser() user: AuthUser): Promise<{ url: string }> {
    return this.calendar.rotate(user);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete()
  revoke(@CurrentUser() user: AuthUser): Promise<void> {
    return this.calendar.revoke(user);
  }
}

@Public()
@Controller('public/calendar')
export class CalendarFeedController {
  constructor(private readonly calendar: CalendarService) {}

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':file')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, max-age=300')
  feed(@Param('file') file: string): Promise<string> {
    if (!file.endsWith('.ics')) throw new NotFoundException();
    return this.calendar.feed(file.slice(0, -4));
  }
}
