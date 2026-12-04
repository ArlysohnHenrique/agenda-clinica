import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { CreatePackageDto, ListChargesQuery, RegisterChargeDto, UpdatePatientBillingDto } from './patient-billing.dto';
import { BillingOverview, ChargeView, PatientBillingService } from './patient-billing.service';

const uuid = new ParseUUIDPipe({ version: '4' });

/** Cobrança do paciente: valor da sessão, mensalidade e pacotes. */
@Controller()
export class PatientBillingController {
  constructor(private readonly billing: PatientBillingService) {}

  @Get('patients/:id/billing')
  overview(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<BillingOverview> {
    return this.billing.overview(user, id);
  }

  @Put('patients/:id/billing')
  update(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: UpdatePatientBillingDto): Promise<BillingOverview> {
    return this.billing.updateSettings(user, id, dto);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('patients/:id/packages')
  createPackage(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: CreatePackageDto) {
    return this.billing.createPackage(user, id, dto);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('patients/:id/monthly-charge')
  chargeMonth(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<ChargeView> {
    return this.billing.chargeMonthNow(user, id);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('packages/:id/charge')
  chargePackage(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<ChargeView> {
    return this.billing.chargePackage(user, id);
  }

  @Roles(Role.ADMIN, Role.RECEPTIONIST)
  @HttpCode(HttpStatus.OK)
  @Post('packages/:id/register')
  registerPackage(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: RegisterChargeDto): Promise<ChargeView> {
    return this.billing.registerPackage(user, id, dto.method);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('packages/:id/cancel')
  cancelPackage(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<void> {
    return this.billing.cancelPackage(user, id);
  }

  @Roles(Role.ADMIN, Role.RECEPTIONIST)
  @Get('charges')
  list(@CurrentUser() user: AuthUser, @Query() query: ListChargesQuery): Promise<ChargeView[]> {
    return this.billing.listCharges(user, query.days);
  }

  // Registrar recebimento é do financeiro (administrador e recepção).
  @Roles(Role.ADMIN, Role.RECEPTIONIST)
  @HttpCode(HttpStatus.OK)
  @Post('charges/:id/register')
  register(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: RegisterChargeDto): Promise<ChargeView> {
    return this.billing.registerCharge(user, id, dto.method);
  }
}
