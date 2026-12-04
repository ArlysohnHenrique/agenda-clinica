import { Module } from '@nestjs/common';
import { DemoModule } from '../demo/demo.module';
import { BillingController, PublicBillingController } from './billing.controller';
import { BillingService } from './billing.service';

@Module({
  imports: [DemoModule],
  controllers: [BillingController, PublicBillingController],
  providers: [BillingService],
  exports: [BillingService],
})
export class BillingModule {}
