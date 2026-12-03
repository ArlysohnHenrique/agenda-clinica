import { Module } from '@nestjs/common';
import { RemindersService } from './reminders.service';
import { WhatsAppSender } from './whatsapp.sender';

@Module({
  providers: [RemindersService, WhatsAppSender],
})
export class RemindersModule {}
