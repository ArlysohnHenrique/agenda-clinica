import { Module } from '@nestjs/common';
import { MercadoPagoOAuthController, PaymentsController, PublicPaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  controllers: [PaymentsController, PublicPaymentsController, MercadoPagoOAuthController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
