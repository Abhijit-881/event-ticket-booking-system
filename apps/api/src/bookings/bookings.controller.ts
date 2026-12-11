import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { BookingsService } from './bookings.service';
import { BookTicketsDto } from './dto/book-tickets.dto';

@Controller('api/v1/events')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post(':id/book')
  book(
    @Param('id', ParseUUIDPipe) eventId: string,
    @Body() { tickets }: BookTicketsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.bookings.book({ eventId, tickets, userId: request.user.id });
  }
}
