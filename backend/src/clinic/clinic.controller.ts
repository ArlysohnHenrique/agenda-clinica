import { Body, Controller, Get, Patch } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { UpdateClinicDto } from './clinic.dto';
import { ClinicService, ClinicView } from './clinic.service';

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
}
