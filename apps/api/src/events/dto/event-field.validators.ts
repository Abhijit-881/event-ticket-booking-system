import { applyDecorators } from '@nestjs/common';
import {
  IsInt,
  IsNumber,
  IsString,
  Matches,
  Min,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { parseEventDate } from '../event-date';

export const WhenProvided = () =>
  ValidateIf((_event, value: unknown) => value !== undefined);

@ValidatorConstraint({ name: 'eventTextCharacters' })
class EventTextCharacters implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return (
      typeof value === 'string' &&
      !value.includes('\u0000') &&
      !/[\uD800-\uDFFF]/u.test(value)
    );
  }
}

export const PlainEventText = () =>
  applyDecorators(
    IsString(),
    Validate(EventTextCharacters, {
      message:
        '$property must contain valid Unicode text without null characters',
    }),
  );

export const EventText = () =>
  applyDecorators(
    PlainEventText(),
    Matches(/\S/, {
      message: '$property must contain a non-whitespace character',
    }),
  );

@ValidatorConstraint({ name: 'futureEventDate' })
class FutureEventDate implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return parseEventDate(value) > Date.now();
  }

  defaultMessage(): string {
    return 'eventDate must be a valid ISO 8601 date in the future';
  }
}

export const EventDate = () => Validate(FutureEventDate);
export const TicketPrice = () =>
  applyDecorators(IsNumber({ allowNaN: false, allowInfinity: false }), Min(0));
export const TotalSeats = () => applyDecorators(IsInt(), Min(1));
