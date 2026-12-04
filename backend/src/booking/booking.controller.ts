import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../common/decorators';
import { CreateBookingDto, SlotsQuery } from './booking.dto';
import { BookingConfirmation, BookingService, PublicClinic } from './booking.service';
import { SlugPipe } from './slug.pipe';

@Public()
@Controller('public/booking/:slug')
export class BookingController {
  constructor(private readonly booking: BookingService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get()
  clinic(@Param('slug', SlugPipe) slug: string): Promise<PublicClinic> {
    return this.booking.getClinic(slug);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('slots')
  slots(@Param('slug', SlugPipe) slug: string, @Query() query: SlotsQuery): Promise<string[]> {
    return this.booking.getSlots(slug, query.professionalId, query.date, query.minutes);
  }

  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  @Post('appointments')
  book(@Param('slug', SlugPipe) slug: string, @Body() dto: CreateBookingDto, @Req() req: Request): Promise<BookingConfirmation> {
    return this.booking.book(slug, dto, req.ip);
  }
}
