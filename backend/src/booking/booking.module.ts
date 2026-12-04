import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { BookingController } from './booking.controller';
import { BookingService } from './booking.service';

@Module({
  imports: [PaymentsModule],
  controllers: [BookingController],
  providers: [BookingService],
})
export class BookingModule {}
