import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { PatientBillingController } from './patient-billing.controller';
import { PatientBillingService } from './patient-billing.service';

@Module({
  imports: [PaymentsModule, WhatsAppModule],
  controllers: [PatientBillingController],
  providers: [PatientBillingService],
})
export class PatientBillingModule {}
