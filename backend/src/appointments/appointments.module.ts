import { Module } from '@nestjs/common';
import { GoogleModule } from '../google/google.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsService } from './appointments.service';

@Module({
  imports: [GoogleModule, WhatsAppModule],
  controllers: [AppointmentsController],
  providers: [AppointmentsService],
})
export class AppointmentsModule {}
