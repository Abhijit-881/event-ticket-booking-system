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
import type { SearchEventsQueryDto } from './dto/search-events-query.dto';
import type { UpdateEventDto } from './dto/update-event.dto';
import { parseEventDate } from './event-date';
import { eventSearchWhere } from './event-search.filters';

const MAX_TICKET_PRICE = '9999999999.99';
const MAX_POSTGRES_INTEGER = 2_147_483_647;

function parseFutureEventDate(value: string): Date {
  const timestamp = parseEventDate(value);
  if (!(timestamp > Date.now())) {
    throw new BadRequestException('eventDate must be in the future');
  }
  return new Date(timestamp);
}

function parseTicketPrice(value: number): Prisma.Decimal {
  const ticketPrice = new Prisma.Decimal(value);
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
  return ticketPrice;
}

function validateTotalSeats(totalSeats: number): void {
  if (
    !Number.isInteger(totalSeats) ||
    totalSeats < 1 ||
    totalSeats > MAX_POSTGRES_INTEGER
  ) {
    throw new BadRequestException(
      `totalSeats must be an integer between 1 and ${MAX_POSTGRES_INTEGER}`,
    );
  }
}

function isDuplicateEventCode(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002' &&
    Array.isArray(error.meta?.target) &&
    error.meta.target.includes('eventCode')
  );
}

function isMissingEvent(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2025'
  );
}

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  async listUpcoming(pagination: ListEventsQueryDto) {
    return this.listEvents(
      { eventDate: { gt: new Date(Date.now()) } },
      pagination,
    );
  }

  async search(query: SearchEventsQueryDto) {
    const where = eventSearchWhere(query);
    return Object.keys(where).length
      ? this.listEvents(where, query)
      : this.listUpcoming(query);
  }

  private async listEvents(
    where: Prisma.EventWhereInput,
    { page, limit }: ListEventsQueryDto,
  ) {
    const skip = (page - 1) * limit;
    if (skip > MAX_POSTGRES_INTEGER) {
      throw new BadRequestException(
        'page and limit produce an offset that is too large',
      );
    }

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
    const eventDate = parseFutureEventDate(date);
    const ticketPrice = parseTicketPrice(price);
    validateTotalSeats(totalSeats);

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
      if (isDuplicateEventCode(error)) {
        throw new ConflictException('Event code is already in use');
      }

      throw error;
    }
  }

  async update(id: string, patch: UpdateEventDto) {
    const {
      eventCode,
      name,
      description,
      venue,
      category,
      eventDate,
      ticketPrice,
      totalSeats,
    } = patch ?? {};
    const data = {
      eventCode,
      name,
      description,
      venue,
      category,
      eventDate:
        eventDate === undefined ? undefined : parseFutureEventDate(eventDate),
      ticketPrice:
        ticketPrice === undefined ? undefined : parseTicketPrice(ticketPrice),
    };
    if (
      totalSeats === undefined &&
      Object.values(data).every((value) => value === undefined)
    ) {
      throw new BadRequestException('Provide at least one field to update');
    }
    if (totalSeats !== undefined) {
      validateTotalSeats(totalSeats);
    }

    try {
      if (totalSeats === undefined) {
        return await this.prisma.event.update({ where: { id }, data });
      }

      return await this.updateCapacity(id, data, () => totalSeats);
    } catch (error) {
      if (isDuplicateEventCode(error)) {
        throw new ConflictException('Event code is already in use');
      }
      if (isMissingEvent(error)) {
        throw new NotFoundException('Event not found');
      }
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    try {
      // PostgreSQL enforces restrictive foreign keys in the delete itself.
      await this.prisma.event.delete({
        where: { id },
        select: { id: true },
      });
    } catch (error) {
      if (isMissingEvent(error)) {
        throw new NotFoundException('Event not found');
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException('Event is in use and cannot be deleted');
      }
      throw error;
    }
  }

  addSeats(id: string, seats: number) {
    return this.updateCapacity(id, {}, (currentTotalSeats) => {
      const totalSeats = currentTotalSeats + seats;
      validateTotalSeats(totalSeats);
      return totalSeats;
    });
  }

  private updateCapacity(
    id: string,
    data: Prisma.EventUpdateInput,
    getTotalSeats: (currentTotalSeats: number) => number,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const [current] = await tx.$queryRaw<
          { totalSeats: number; availableSeats: number }[]
        >`
        SELECT "totalSeats", "availableSeats"
        FROM "Event"
        WHERE "id" = ${id}::uuid
        FOR UPDATE
      `;
        if (!current) {
          throw new NotFoundException('Event not found');
        }

        const totalSeats = getTotalSeats(current.totalSeats);
        const unavailableSeats = current.totalSeats - current.availableSeats;
        if (totalSeats < unavailableSeats) {
          throw new BadRequestException(
            'totalSeats cannot be lower than the number of unavailable seats',
          );
        }

        return tx.event.update({
          where: { id },
          data: {
            ...data,
            totalSeats,
            availableSeats: totalSeats - unavailableSeats,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
