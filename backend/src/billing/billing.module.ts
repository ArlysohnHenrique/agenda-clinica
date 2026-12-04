import { Global, Module } from '@nestjs/common';
import { DemoModule } from '../demo/demo.module';
import { BillingController, PublicBillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { LimitsService } from './limits.service';

/** Global: os limites dos planos são conferidos em vários módulos (pacientes, equipe, cobranças). */
@Global()
@Module({
  imports: [DemoModule],
  controllers: [BillingController, PublicBillingController],
  providers: [BillingService, LimitsService],
  exports: [BillingService, LimitsService],
})
export class BillingModule {}
