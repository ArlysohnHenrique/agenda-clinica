import { Module } from '@nestjs/common';
import { CalendarFeedController, CalendarSettingsController } from './calendar.controller';
import { CalendarService } from './calendar.service';

@Module({
  controllers: [CalendarSettingsController, CalendarFeedController],
  providers: [CalendarService],
})
export class CalendarModule {}
