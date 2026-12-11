import {
  EventDate,
  EventText,
  PlainEventText,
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
  @PlainEventText()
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
