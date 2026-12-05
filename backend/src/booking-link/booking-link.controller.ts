import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/decorators';
import { SendBookingLinkDto } from './booking-link.dto';
import { BookingLinkResult, BookingLinkService } from './booking-link.service';

@Controller('booking-link')
export class BookingLinkController {
  constructor(private readonly bookingLink: BookingLinkService) {}

  /** Manda o link do autoagendamento pelo WhatsApp do sistema para os pacientes escolhidos. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('send')
  send(@CurrentUser() user: AuthUser, @Body() dto: SendBookingLinkDto): Promise<BookingLinkResult> {
    return this.bookingLink.send(user, dto);
  }
}
