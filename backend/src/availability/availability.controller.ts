import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { ReplaceAvailabilityDto } from './availability.dto';
import { AvailabilityService, AvailabilityView } from './availability.service';

const uuid = new ParseUUIDPipe({ version: '4' });

// Ver: toda a equipe (a agenda marca o que fica fora do horário). Alterar: só profissionais e administrador.
@Controller('users/:userId/availability')
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Param('userId', uuid) userId: string): Promise<AvailabilityView[]> {
    return this.availability.list(user, userId);
  }

  @Roles(Role.ADMIN, Role.PROFESSIONAL)
  @Put()
  replace(@CurrentUser() user: AuthUser, @Param('userId', uuid) userId: string, @Body() dto: ReplaceAvailabilityDto): Promise<AvailabilityView[]> {
    return this.availability.replace(user, userId, dto.items);
  }
}
