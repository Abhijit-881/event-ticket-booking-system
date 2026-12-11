import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateEventDto } from './dto/create-event.dto';

const MAX_TICKET_PRICE = '9999999999.99';
const MAX_TOTAL_SEATS = 2_147_483_647;

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  async create({
    eventCode,
    name,
    description = '',
    venue,
    category,
    eventDate: date,
    ticketPrice: price,
    totalSeats,
  }: CreateEventDto) {
    const eventDate = new Date(date);
    if (!(eventDate.getTime() > Date.now())) {
      throw new BadRequestException('eventDate must be in the future');
    }

    const ticketPrice = new Prisma.Decimal(price);
    if (
      !ticketPrice.isFinite() ||
      ticketPrice.lessThan(0) ||
      ticketPrice.greaterThan(MAX_TICKET_PRICE) ||
      ticketPrice.decimalPlaces() > 2
    ) {
      throw new BadRequestException(
        `ticketPrice must be between 0 and ${MAX_TICKET_PRICE} with at most two decimal places`,
      );
    }

    if (
      !Number.isInteger(totalSeats) ||
      totalSeats < 1 ||
      totalSeats > MAX_TOTAL_SEATS
    ) {
      throw new BadRequestException(
        `totalSeats must be an integer between 1 and ${MAX_TOTAL_SEATS}`,
      );
    }

    try {
      return await this.prisma.event.create({
        data: {
          eventCode,
          name,
          description,
          venue,
          category,
          eventDate,
          ticketPrice,
          totalSeats,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        Array.isArray(error.meta?.target) &&
        error.meta.target.includes('eventCode')
      ) {
        throw new ConflictException('Event code is already in use');
      }

      throw error;
    }
  }
}
