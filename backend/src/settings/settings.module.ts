import { Global, Module } from '@nestjs/common';
import { SettingsService } from './settings.service';

/** Configurações editáveis pelo painel da plataforma, disponíveis para todos os módulos. */
@Global()
@Module({
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
