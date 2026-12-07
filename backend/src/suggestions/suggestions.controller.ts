import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators';
import { PlatformGuard, type PlatformRequest } from '../platform/platform.guard';
import { CreateSuggestionDto, MergeSuggestionDto, UpdateSuggestionDto } from './suggestions.dto';
import { SuggestionsService } from './suggestions.service';

/** Aba "Sugestões": qualquer usuário de clínica vê o quadro, envia e vota. */
@Controller('suggestions')
export class SuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  @Get()
  board(@CurrentUser() user: AuthUser) {
    return this.suggestions.board(user);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSuggestionDto) {
    return this.suggestions.create(user, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  withdraw(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.suggestions.withdraw(user, id);
  }

  @Post(':id/vote')
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  vote(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.suggestions.vote(user, id, true);
  }

  @Delete(':id/vote')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  unvote(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.suggestions.vote(user, id, false);
  }
}

/** Moderação no painel da plataforma (mesmo acesso do painel: lista de e-mails + 2FA). */
@Controller('platform/suggestions')
@UseGuards(PlatformGuard)
export class PlatformSuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  @Get()
  list() {
    return this.suggestions.list();
  }

  @Put(':id')
  @HttpCode(204)
  update(@Req() req: PlatformRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSuggestionDto) {
    return this.suggestions.update(actor(req), id, dto);
  }

  @Post(':id/merge')
  @HttpCode(204)
  merge(@Req() req: PlatformRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MergeSuggestionDto) {
    return this.suggestions.merge(actor(req), id, dto.targetId);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Req() req: PlatformRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.suggestions.remove(actor(req), id);
  }
}

function actor(req: PlatformRequest) {
  return { user: req.user, email: req.platformEmail ?? '', ip: req.ip };
}
