import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { CreatePatientDto, ListPatientsQuery, UpdatePatientDto } from './patients.dto';
import { Paginated, PatientsService, PatientView } from './patients.service';
import { PrivacyService } from './privacy.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('patients')
export class PatientsController {
  constructor(
    private readonly patients: PatientsService,
    private readonly privacy: PrivacyService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListPatientsQuery): Promise<Paginated<PatientView>> {
    return this.patients.list(user, query);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<PatientView> {
    return this.patients.get(user, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePatientDto): Promise<PatientView> {
    return this.patients.create(user, dto);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: UpdatePatientDto): Promise<PatientView> {
    return this.patients.update(user, id, dto);
  }

  @Post(':id/archive')
  archive(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<PatientView> {
    return this.patients.setArchived(user, id, true);
  }

  @Post(':id/unarchive')
  unarchive(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<PatientView> {
    return this.patients.setArchived(user, id, false);
  }

  /** LGPD: exportação dos dados do titular. */
  @Roles(Role.ADMIN)
  @Get(':id/export')
  export(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.privacy.export(user, id);
  }

  /** LGPD: eliminação por anonimização (bloqueada se houver prontuário). */
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post(':id/anonymize')
  anonymize(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<void> {
    return this.privacy.anonymize(user, id);
  }
}
