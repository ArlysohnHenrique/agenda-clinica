import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { PlatformController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformService } from './platform.service';
import { BackupModule } from './backup.module';

@Module({
  imports: [BillingModule, WhatsAppModule, BackupModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformGuard],
})
export class PlatformModule {}
