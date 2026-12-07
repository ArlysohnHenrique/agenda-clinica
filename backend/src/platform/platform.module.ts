import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { PlatformController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformService } from './platform.service';
import { BackupService } from './backup.service';

@Module({
  imports: [BillingModule, WhatsAppModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformGuard, BackupService],
})
export class PlatformModule {}
