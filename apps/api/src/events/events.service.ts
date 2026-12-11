import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateEventDto } from './dto/create-event.dto';
import type { ListEventsQueryDto } from './dto/list-events-query.dto';

const MAX_TICKET_PRICE = '9999999999.99';
const MAX_POSTGRES_INTEGER = 2_147_483_647;

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  async listUpcoming({ page, limit }: ListEventsQueryDto) {
    const skip = (page - 1) * limit;
    if (skip > MAX_POSTGRES_INTEGER) {
      throw new BadRequestException(
        'page and limit produce an offset that is too large',
      );
    }

    const where = { eventDate: { gt: new Date(Date.now()) } };
    const [data, total] = await this.prisma.$transaction(
      [
        this.prisma.event.findMany({
          where,
          orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
        }),
        this.prisma.event.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findById(id: string) {
    const event = await this.prisma.event.findUnique({ where: { id } });
    if (!event) {
      throw new NotFoundException('Event not found');
    }

    return event;
  }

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
      totalSeats > MAX_POSTGRES_INTEGER
    ) {
      throw new BadRequestException(
        `totalSeats must be an integer between 1 and ${MAX_POSTGRES_INTEGER}`,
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
