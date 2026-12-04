import { Module } from '@nestjs/common';
import { GoogleModule } from '../google/google.module';
import { PaymentsModule } from '../payments/payments.module';
import { WaitlistModule } from '../waitlist/waitlist.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { PortalLinkController, PublicPortalController } from './portal.controller';
import { PortalService } from './portal.service';

@Module({
  imports: [GoogleModule, PaymentsModule, WaitlistModule, WhatsAppModule],
  controllers: [PortalLinkController, PublicPortalController],
  providers: [PortalService],
})
export class PortalModule {}
