import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseEnumPipe, ParseUUIDPipe, Patch, Post, Put, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { AuthCookies } from '../auth/auth-cookies';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { ImageKind, ProfessionalProfile, ProfessionalProfileService } from './professional-profile.service';
import {
  ChangePasswordDto,
  CreateUserDto,
  UpdateBookingApprovalDto,
  UpdateNoticePhoneDto,
  UpdateProfessionalProfileDto,
  UpdateThemeDto,
  UpdateUserDto,
  UploadImageDto,
} from './users.dto';
import { UsersService, UserView } from './users.service';

const IMAGE_KINDS = { logo: 'logo', assinatura: 'assinatura' } as const;

@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly cookies: AuthCookies,
    private readonly profiles: ProfessionalProfileService,
  ) {}

  /** Todos da clínica podem ver a equipe (necessário para escolher o profissional na agenda). */
  @Get()
  list(@CurrentUser() user: AuthUser): Promise<UserView[]> {
    return this.users.list(user);
  }

  @Roles(Role.ADMIN)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateUserDto): Promise<UserView> {
    return this.users.create(user, dto);
  }

  @Roles(Role.ADMIN)
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateUserDto,
  ): Promise<UserView> {
    return this.users.update(user, id, dto);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('me/password')
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.users.changeOwnPassword(user, dto);
    this.cookies.clear(res);
  }

  /** Aparência do sistema: cada pessoa escolhe a sua. */
  @HttpCode(HttpStatus.NO_CONTENT)
  @Patch('me/theme')
  async updateTheme(@CurrentUser() user: AuthUser, @Body() dto: UpdateThemeDto): Promise<void> {
    await this.users.updateTheme(user, dto.theme);
  }

  /** Agendamento online com aprovação: cada profissional escolhe se aprova os pedidos antes de confirmar. */
  @Roles(Role.ADMIN, Role.PROFESSIONAL)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Patch('me/booking-approval')
  async updateBookingApproval(@CurrentUser() user: AuthUser, @Body() dto: UpdateBookingApprovalDto): Promise<void> {
    await this.users.updateBookingApproval(user, dto.enabled);
  }

  /** WhatsApp dos avisos: cada profissional preenche o seu (o administrador também edita o de todos, no agendamento online). */
  @Roles(Role.ADMIN, Role.PROFESSIONAL)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Patch('me/notice-phone')
  async updateNoticePhone(@CurrentUser() user: AuthUser, @Body() dto: UpdateNoticePhoneDto): Promise<void> {
    await this.users.updateNoticePhone(user, dto.whatsappPhone ?? null);
  }

  /** Dados profissionais dos documentos. Quem atende (admin e profissional) edita o próprio. */
  @Roles(Role.ADMIN, Role.PROFESSIONAL)
  @Patch('me/profile')
  updateProfile(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfessionalProfileDto): Promise<ProfessionalProfile> {
    return this.profiles.update(user, dto);
  }

  @Roles(Role.ADMIN, Role.PROFESSIONAL)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Put('me/images/:kind')
  uploadImage(
    @CurrentUser() user: AuthUser,
    @Param('kind', new ParseEnumPipe(IMAGE_KINDS)) kind: ImageKind,
    @Body() dto: UploadImageDto,
  ): Promise<ProfessionalProfile> {
    return this.profiles.setImage(user, kind, dto.dataUrl);
  }

  @Roles(Role.ADMIN, Role.PROFESSIONAL)
  @Delete('me/images/:kind')
  removeImage(@CurrentUser() user: AuthUser, @Param('kind', new ParseEnumPipe(IMAGE_KINDS)) kind: ImageKind): Promise<ProfessionalProfile> {
    return this.profiles.removeImage(user, kind);
  }

  @Get(':id/profile')
  profile(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<ProfessionalProfile> {
    return this.profiles.get(user, id);
  }
}
