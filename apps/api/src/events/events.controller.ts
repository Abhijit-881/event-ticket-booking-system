import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { CreateEventDto } from './dto/create-event.dto';
import { ListEventsQueryDto } from './dto/list-events-query.dto';
import { EventsService } from './events.service';

@Controller('api/v1/events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Public()
  @Get()
  listUpcoming(@Query() pagination: ListEventsQueryDto) {
    return this.events.listUpcoming(pagination);
  }

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() event: CreateEventDto) {
    return this.events.create(event);
  }
}
