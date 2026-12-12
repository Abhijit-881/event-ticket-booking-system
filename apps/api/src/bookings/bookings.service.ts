import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Booking, BookingStatus, Event, Prisma } from '@prisma/client';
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

  cancel(bookingId: string, userId: string): Promise<Booking> {
    return this.prisma.$transaction(
      async (transaction) => {
        // Coordinate with purchases and capacity changes by locking the event first.
        const [event] = await transaction.$queryRaw<
          Pick<Event, 'id' | 'eventDate'>[]
        >`
          SELECT event."id", event."eventDate"
          FROM "Event" AS event
          JOIN "Booking" AS booking ON booking."eventId" = event."id"
          WHERE booking."id" = ${bookingId}::uuid
            AND booking."userId" = ${userId}::uuid
          FOR UPDATE OF event
        `;
        if (!event) {
          throw new NotFoundException('Booking not found');
        }

        const where = { id: bookingId, userId, eventId: event.id };
        // Read the status after obtaining the lock so a waiting request sees any prior cancellation.
        const booking = await transaction.booking.findUnique({ where });
        if (!booking) {
          throw new NotFoundException('Booking not found');
        }
        if (booking.status === BookingStatus.CANCELLED) {
          throw new ConflictException('Booking is already cancelled');
        }
        if (event.eventDate.getTime() <= Date.now()) {
          throw new ConflictException('Event has already started');
        }

        await transaction.event.update({
          where: { id: event.id },
          data: { availableSeats: { increment: booking.quantity } },
        });
        return transaction.booking.update({
          where,
          data: { status: BookingStatus.CANCELLED },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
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
