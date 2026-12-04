import { Module } from '@nestjs/common';
import { GoogleModule } from '../google/google.module';
import { WaConnectionService } from './wa-connection.service';
import { WaOutboxService } from './wa-outbox.service';

/** WhatsApp embutido: conexão própria (QR Code) e fila de mensagens automáticas. */
@Module({
  imports: [GoogleModule],
  providers: [WaConnectionService, WaOutboxService],
  exports: [WaConnectionService, WaOutboxService],
})
export class WhatsAppModule {}
