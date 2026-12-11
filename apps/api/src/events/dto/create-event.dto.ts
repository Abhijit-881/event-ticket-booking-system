import { IsString } from 'class-validator';
import {
  EventDate,
  EventText,
  TicketPrice,
  TotalSeats,
  WhenProvided,
} from './event-field.validators';

export class CreateEventDto {
  @EventText()
  eventCode!: string;

  @EventText()
  name!: string;

  @WhenProvided()
  @IsString()
  description?: string;

  @EventText()
  venue!: string;

  @EventText()
  category!: string;

  @EventDate()
  eventDate!: string;

  @TicketPrice()
  ticketPrice!: number;

  @TotalSeats()
  totalSeats!: number;
}
