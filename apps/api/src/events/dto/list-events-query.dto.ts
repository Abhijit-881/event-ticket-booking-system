import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

function parseIntegerQueryParam({ value }: { value: unknown }): unknown {
  return typeof value === 'string' && value.length > 0 && !/\D/.test(value)
    ? Number(value)
    : value;
}

export class ListEventsQueryDto {
  @Transform(parseIntegerQueryParam)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page = 1;

  @Transform(parseIntegerQueryParam)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
