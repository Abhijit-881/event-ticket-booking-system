import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  isISO8601,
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
import { rejectMalformedUnicode } from '../../common/validation/reject-malformed-unicode';

const RequiredText = () =>
  applyDecorators(
    Transform(rejectMalformedUnicode),
    IsString(),
    Matches(/\S/, {
      message: '$property must contain a non-whitespace character',
    }),
  );

@ValidatorConstraint({ name: 'futureEventDate' })
class FutureEventDate implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return (
      typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) &&
      isISO8601(value, { strict: true, strictSeparator: true }) &&
      Date.parse(value) > Date.now()
    );
  }

  defaultMessage(): string {
    return 'eventDate must be a valid ISO 8601 date in the future';
  }
}

export class CreateEventDto {
  @RequiredText()
  eventCode!: string;

  @RequiredText()
  name!: string;

  @ValidateIf((_event, value: unknown) => value !== undefined)
  @IsString()
  description?: string;

  @RequiredText()
  venue!: string;

  @RequiredText()
  category!: string;

  @Validate(FutureEventDate)
  eventDate!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  ticketPrice!: number;

  @IsInt()
  @Min(1)
  totalSeats!: number;
}
