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

@Controller('api/v1/events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Public()
  @Get()
  listUpcoming(@Query() pagination: ListEventsQueryDto) {
    return this.events.listUpcoming(pagination);
  }

  @Public()
  @Get('search')
  search(@Query() query: SearchEventsQueryDto) {
    return this.events.search(query);
  }

  @Public()
  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.events.findById(id);
  }

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() event: CreateEventDto) {
    return this.events.create(event);
  }

  @Post(':id/add-seats')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  addSeats(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { seats }: AddSeatsDto,
  ) {
    return this.events.addSeats(id, seats);
  }

  @Put(':id')
  @Roles(Role.ADMIN)
  replace(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() event: CreateEventDto,
  ) {
    const { description = '', ...fields } = event;
    return this.events.update(id, { ...fields, description });
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() event: UpdateEventDto,
  ) {
    return this.events.update(id, event);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.events.remove(id);
  }
}
