import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Put } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { UpdateBookingOptionsDto, UpdateClinicDto } from './clinic.dto';
import { BookingOptionsView, ClinicService, ClinicView } from './clinic.service';

@Controller('clinic')
export class ClinicController {
  constructor(private readonly clinic: ClinicService) {}

  @Get()
  get(@CurrentUser() user: AuthUser): Promise<ClinicView> {
    return this.clinic.get(user);
  }

  @Roles(Role.ADMIN)
  @Patch()
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateClinicDto): Promise<ClinicView> {
    return this.clinic.update(user, dto);
  }

  @Roles(Role.ADMIN)
  @Get('booking-options')
  bookingOptions(@CurrentUser() user: AuthUser): Promise<BookingOptionsView[]> {
    return this.clinic.listBookingOptions(user);
  }

  @Roles(Role.ADMIN)
  @Put('booking-options/:userId')
  updateBookingOptions(
    @CurrentUser() user: AuthUser,
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
    @Body() dto: UpdateBookingOptionsDto,
  ): Promise<BookingOptionsView> {
    return this.clinic.updateBookingOptions(user, userId, dto);
  }
}
