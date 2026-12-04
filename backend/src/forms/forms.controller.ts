import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Public, Roles } from '../common/decorators';
import { AnswerFormDto, CreateFormDto } from './forms.dto';
import { FormRequestView, FormsService, PublicFormView } from './forms.service';

const uuid = new ParseUUIDPipe({ version: '4' });

/** Formulários do paciente: dado clínico, só de quem atende (como o prontuário). */
@Roles(Role.PROFESSIONAL, Role.ADMIN)
@Controller()
export class FormsController {
  constructor(private readonly forms: FormsService) {}

  @Get('patients/:id/forms')
  list(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<FormRequestView[]> {
    return this.forms.list(user, id);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('patients/:id/forms')
  create(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Body() dto: CreateFormDto): Promise<FormRequestView> {
    return this.forms.create(user, id, dto.kind, dto.sendWhatsApp ?? false);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('forms/:id/resend')
  resend(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<FormRequestView> {
    return this.forms.resend(user, id);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('forms/:id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string): Promise<void> {
    return this.forms.cancel(user, id);
  }
}

/** Página aberta do paciente (pelo link). */
@Public()
@Controller('public/forms')
export class PublicFormsController {
  constructor(private readonly forms: FormsService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get(':token')
  get(@Param('token') token: string): Promise<PublicFormView> {
    return this.forms.getPublic(token);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post(':token')
  answer(@Param('token') token: string, @Body() dto: AnswerFormDto): Promise<{ risk: boolean }> {
    return this.forms.answer(token, dto.answers);
  }
}
