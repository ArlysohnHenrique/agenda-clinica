import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { CreateRecordDto } from './records.dto';
import { RecordsService, RecordView } from './records.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Roles(Role.PROFESSIONAL, Role.ADMIN)
@Controller('patients/:patientId/records')
export class RecordsController {
  constructor(private readonly records: RecordsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Param('patientId', uuid) patientId: string): Promise<RecordView[]> {
    return this.records.list(user, patientId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Param('patientId', uuid) patientId: string, @Body() dto: CreateRecordDto): Promise<RecordView> {
    return this.records.create(user, patientId, dto);
  }
}
