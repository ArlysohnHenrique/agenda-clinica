import { Module } from '@nestjs/common';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { BookingLinkController } from './booking-link.controller';
import { BookingLinkService } from './booking-link.service';

@Module({
  imports: [WhatsAppModule],
  controllers: [BookingLinkController],
  providers: [BookingLinkService],
})
export class BookingLinkModule {}
