import { Max } from 'class-validator';
import { TotalSeats } from './event-field.validators';

export class AddSeatsDto {
  @TotalSeats()
  @Max(2_147_483_647)
  seats!: number;
}
