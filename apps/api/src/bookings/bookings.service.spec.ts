import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type Booking,
  BookingStatus,
  type Event,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BookingsService } from './bookings.service';

describe('BookingsService.book', () => {
  const now = Date.parse('2030-07-01T12:00:00Z');
  const input = {
    userId: '2f5d39a6-9068-4285-8152-4d69898027df',
    eventId: '897e852a-fc24-4131-9d26-b237034b671c',
    tickets: 2,
  };
  const price = new Prisma.Decimal('19.95');
  const total = new Prisma.Decimal('39.90');
  const availableEvent = {
    eventDate: new Date(now + 1),
    availableSeats: 2,
    ticketPrice: price,
    totalAmount: total,
  };
  const booking: Booking = {
    id: '177bbfe8-30dd-418b-947c-b9114bd62051',
    bookingCode: 'booking-code',
    userId: input.userId,
    eventId: input.eventId,
    quantity: input.tickets,
    ticketPrice: price,
    totalAmount: total,
    status: BookingStatus.CONFIRMED,
    createdAt: new Date(now),
    updatedAt: new Date(now),
  };
  const findLockedEvent = jest.fn<
    Promise<
      (Pick<Event, 'eventDate' | 'availableSeats' | 'ticketPrice'> &
        Pick<Booking, 'totalAmount'>)[]
    >,
    []
  >();
  const create = jest.fn<Promise<Booking>, [Prisma.BookingCreateArgs]>();
  const update = jest.fn();
  const tx = {
    $queryRaw: findLockedEvent,
    event: { update },
    booking: { create },
  };
  let service: BookingsService;

  beforeEach(async () => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    findLockedEvent.mockReset();
    create.mockReset();
    update.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        BookingsService,
        {
          provide: PrismaService,
          useValue: {
            $transaction: (
              operation: (client: typeof tx) => Promise<Booking>,
            ) => operation(tx),
          },
        },
      ],
    }).compile();
    service = module.get(BookingsService);
  });

  afterEach(() => jest.restoreAllMocks());

  function expectNoWrites() {
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  }

  it('returns the booking, deducts the requested seats, and stores the authenticated buyer and price', async () => {
    findLockedEvent.mockResolvedValue([availableEvent]);
    create.mockResolvedValue(booking);

    await expect(service.book(input)).resolves.toEqual(booking);
    expect(findLockedEvent).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: input.eventId },
        data: { availableSeats: { decrement: input.tickets } },
      }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          bookingCode: expect.any(String),
          userId: input.userId,
          eventId: input.eventId,
          quantity: input.tickets,
          ticketPrice: price,
          totalAmount: total,
        }),
      }),
    );
  });

  it('rejects an unknown event', async () => {
    findLockedEvent.mockResolvedValue([]);
    await expect(service.book(input)).rejects.toBeInstanceOf(NotFoundException);
    expectNoWrites();
  });

  it.each([-1, 0])(
    'rejects events at or before the current instant (offset %i ms)',
    async (offset) => {
      findLockedEvent.mockResolvedValue([
        {
          ...availableEvent,
          eventDate: new Date(now + offset),
          availableSeats: 10,
        },
      ]);
      const result = service.book(input);
      await expect(result).rejects.toBeInstanceOf(ConflictException);
      await expect(result).rejects.toThrow('Event has already started');
      expectNoWrites();
    },
  );

  it('rejects requests for more seats than are available', async () => {
    findLockedEvent.mockResolvedValue([
      { ...availableEvent, availableSeats: 1 },
    ]);
    await expect(service.book(input)).rejects.toThrow(
      'Insufficient available seats',
    );
    expectNoWrites();
  });
});
