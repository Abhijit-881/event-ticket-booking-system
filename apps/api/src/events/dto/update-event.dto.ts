import { IsString } from 'class-validator';
import {
  EventDate,
  EventText,
  TicketPrice,
  TotalSeats,
  WhenProvided,
} from './event-field.validators';

export class UpdateEventDto {
  @WhenProvided()
  @EventText()
  eventCode?: string;

  @WhenProvided()
  @EventText()
  name?: string;

  @WhenProvided()
  @IsString()
  description?: string;

  @WhenProvided()
  @EventText()
  venue?: string;

  @WhenProvided()
  @EventText()
  category?: string;

  @WhenProvided()
  @EventDate()
  eventDate?: string;

  @WhenProvided()
  @TicketPrice()
  ticketPrice?: number;

  @WhenProvided()
  @TotalSeats()
  totalSeats?: number;
}
