import { Module } from '@nestjs/common';
import { DemoModule } from '../demo/demo.module';
import { GoogleModule } from '../google/google.module';
import { WaConnectionService } from './wa-connection.service';
import { WaOutboxService } from './wa-outbox.service';
import { WaTemplatesService } from './wa-templates.service';

/** WhatsApp embutido: conexão própria (QR Code) e fila de mensagens automáticas. */
@Module({
  imports: [GoogleModule, DemoModule],
  providers: [WaConnectionService, WaOutboxService, WaTemplatesService],
  exports: [WaConnectionService, WaOutboxService, WaTemplatesService],
})
export class WhatsAppModule {}
