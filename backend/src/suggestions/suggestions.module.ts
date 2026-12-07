import { Module } from '@nestjs/common';
import { PlatformGuard } from '../platform/platform.guard';
import { PlatformSuggestionsController, SuggestionsController } from './suggestions.controller';
import { SuggestionsService } from './suggestions.service';

@Module({
  controllers: [SuggestionsController, PlatformSuggestionsController],
  providers: [SuggestionsService, PlatformGuard],
})
export class SuggestionsModule {}
