import {
  ConflictException,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type Event, type Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BookingsService } from './bookings.service';

describe('BookingsService.book', () => {
  const now = Date.parse('2030-07-01T12:00:00Z');
  const input = {
    userId: '2f5d39a6-9068-4285-8152-4d69898027df',
    eventId: '897e852a-fc24-4131-9d26-b237034b671c',
    tickets: 2,
  };
  const findUnique = jest.fn<
    Promise<Pick<Event, 'eventDate' | 'availableSeats'> | null>,
    [Prisma.EventFindUniqueArgs]
  >();
  const create = jest.fn();
  const update = jest.fn();
  let service: BookingsService;

  beforeEach(async () => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    findUnique.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        BookingsService,
        {
          provide: PrismaService,
          useValue: { event: { findUnique, update }, booking: { create } },
        },
      ],
    }).compile();
    service = module.get(BookingsService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('checks the requested event and returns 501 for an eligible request without writing', async () => {
    findUnique.mockResolvedValue({
      eventDate: new Date(now + 1),
      availableSeats: 2,
    });

    await expect(service.book(input)).rejects.toBeInstanceOf(
      NotImplementedException,
    );
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: input.eventId },
      select: { eventDate: true, availableSeats: true },
    });
  });

  it('rejects an unknown event', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.book(input)).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each([-1, 0])(
    'rejects events at or before the current instant (offset %i ms)',
    async (offset) => {
      findUnique.mockResolvedValue({
        eventDate: new Date(now + offset),
        availableSeats: 10,
      });
      const result = service.book(input);
      await expect(result).rejects.toBeInstanceOf(ConflictException);
      await expect(result).rejects.toThrow('Event has already started');
    },
  );

  it('rejects requests for more seats than are available', async () => {
    findUnique.mockResolvedValue({
      eventDate: new Date(now + 1),
      availableSeats: 1,
    });
    await expect(service.book(input)).rejects.toThrow(
      'Insufficient available seats',
    );
  });
});
