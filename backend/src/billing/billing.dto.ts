import { BillingCycle } from '@prisma/client';
import { IsEnum, IsIn } from 'class-validator';

export class CheckoutDto {
  @IsIn(['PROFESSIONAL', 'CLINIC'])
  plan!: 'PROFESSIONAL' | 'CLINIC';

  @IsEnum(BillingCycle)
  cycle!: BillingCycle;

  @IsIn(['PIX', 'CARD'])
  method!: 'PIX' | 'CARD';
}
