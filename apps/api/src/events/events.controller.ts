import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { AddSeatsDto } from './dto/add-seats.dto';
import { CreateEventDto } from './dto/create-event.dto';
import { ListEventsQueryDto } from './dto/list-events-query.dto';
import { SearchEventsQueryDto } from './dto/search-events-query.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { EventsService } from './events.service';

@Controller('api')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Public()
  @Get(['v1/events', 'events'])
  listUpcoming(@Query() pagination: ListEventsQueryDto) {
    return this.events.listUpcoming(pagination);
  }

  @Public()
  @Get(['v1/events/search', 'events/search'])
  search(@Query() query: SearchEventsQueryDto) {
    return this.events.search(query);
  }

  @Public()
  @Get('v1/events/:id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.events.findById(id);
  }

  @Post(['v1/events', 'events'])
  @Roles(Role.ADMIN)
  create(@Body() event: CreateEventDto) {
    return this.events.create(event);
  }

  @Post(['v1/events/:id/add-seats', 'events/:id/add-seats'])
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  addSeats(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { seats }: AddSeatsDto,
  ) {
    return this.events.addSeats(id, seats);
  }

  @Put(['v1/events/:id', 'events/:id'])
  @Roles(Role.ADMIN)
  replace(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() event: CreateEventDto,
  ) {
    const { description = '', ...fields } = event;
    return this.events.update(id, { ...fields, description });
  }

  @Patch('v1/events/:id')
  @Roles(Role.ADMIN)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() event: UpdateEventDto,
  ) {
    return this.events.update(id, event);
  }

  @Delete(['v1/events/:id', 'events/:id'])
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.events.remove(id);
  }
}
