import { IsString } from 'class-validator';
import { EventText, WhenProvided } from './event-field.validators';
import { ListEventsQueryDto } from './list-events-query.dto';

export class SearchEventsQueryDto extends ListEventsQueryDto {
  @WhenProvided()
  @EventText()
  name?: string;

  @WhenProvided()
  @EventText()
  venue?: string;

  @WhenProvided()
  @EventText()
  category?: string;

  @WhenProvided()
  @IsString()
  startDate?: string;

  @WhenProvided()
  @IsString()
  endDate?: string;

  @WhenProvided()
  @IsString()
  minPrice?: string;

  @WhenProvided()
  @IsString()
  maxPrice?: string;
}
