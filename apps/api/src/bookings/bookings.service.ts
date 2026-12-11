import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Booking, Event, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type BookingRequest = {
  userId: string;
  eventId: string;
  tickets: number;
};

type LockedEvent = Pick<Event, 'eventDate' | 'availableSeats' | 'ticketPrice'> &
  Pick<Booking, 'totalAmount'>;

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

  findByUser(userId: string) {
    return this.prisma.booking.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        bookingCode: true,
        eventId: true,
        event: { select: { id: true, name: true, venue: true, eventDate: true } },
        quantity: true,
        ticketPrice: true,
        totalAmount: true,
        status: true,
        createdAt: true,
      },
    });
  }

  async book({ userId, eventId, tickets }: BookingRequest): Promise<Booking> {
    return this.prisma.$transaction(
      async (transaction) => {
        const [event] = await transaction.$queryRaw<LockedEvent[]>`
          SELECT "eventDate", "availableSeats", "ticketPrice",
                 "ticketPrice" * ${tickets.toString()}::numeric AS "totalAmount"
          FROM "Event"
          WHERE "id" = ${eventId}::uuid
          FOR UPDATE
        `;

        if (!event) {
          throw new NotFoundException('Event not found');
        }
        if (event.eventDate.getTime() <= Date.now()) {
          throw new ConflictException('Event has already started');
        }
        if (tickets > event.availableSeats) {
          throw new ConflictException('Insufficient available seats');
        }

        await transaction.event.update({
          where: { id: eventId },
          data: { availableSeats: { decrement: tickets } },
        });

        return transaction.booking.create({
          data: {
            bookingCode: randomUUID(),
            userId,
            eventId,
            quantity: tickets,
            ticketPrice: event.ticketPrice,
            totalAmount: event.totalAmount,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
