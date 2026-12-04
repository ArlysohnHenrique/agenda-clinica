import { Module } from '@nestjs/common';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { FormsController, PublicFormsController } from './forms.controller';
import { FormsService } from './forms.service';

@Module({
  imports: [WhatsAppModule],
  controllers: [FormsController, PublicFormsController],
  providers: [FormsService],
})
export class FormsModule {}
