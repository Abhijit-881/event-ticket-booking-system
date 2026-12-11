import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { BookingsService } from './bookings.service';
import { BookTicketsDto } from './dto/book-tickets.dto';

@Controller('api')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get(['v1/bookings/me', 'bookings/me'])
  findMine(@Req() request: AuthenticatedRequest) {
    return this.bookings.findByUser(request.user.id);
  }

  @Post(['v1/bookings/:id/cancel', 'bookings/:id/cancel'])
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id', ParseUUIDPipe) bookingId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.bookings.cancel(bookingId, request.user.id);
  }

  @Post(['v1/events/:id/book', 'events/:id/book'])
  book(
    @Param('id', ParseUUIDPipe) eventId: string,
    @Body() { tickets }: BookTicketsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.bookings.book({ eventId, tickets, userId: request.user.id });
  }
}
