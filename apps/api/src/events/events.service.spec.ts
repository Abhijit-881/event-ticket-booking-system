import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type Event, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from './events.service';

describe('EventsService', () => {
  const input = {
    eventCode: 'SUMMER-CONCERT',
    name: 'Summer Concert',
    venue: 'Civic Hall',
    category: 'Music',
    eventDate: new Date(Date.now() + 86_400_000).toISOString(),
    ticketPrice: 125.5,
    totalSeats: 50,
  };
  const persistenceData = {
    ...input,
    description: '',
    eventDate: new Date(input.eventDate),
    ticketPrice: new Prisma.Decimal(input.ticketPrice),
  };
  const event = {
    ...persistenceData,
    id: '691e5661-5384-4735-bdac-c72946b394fd',
    availableSeats: 50,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const create = jest.fn<Promise<Event>, [Prisma.EventCreateArgs]>();
  const findUnique = jest.fn<
    Promise<Event | null>,
    [Prisma.EventFindUniqueArgs]
  >();
  let service: EventsService;

  beforeEach(async () => {
    create.mockReset().mockResolvedValue(event);
    findUnique.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        EventsService,
        { provide: PrismaService, useValue: { event: { create, findUnique } } },
      ],
    }).compile();
    service = module.get(EventsService);
  });

  it('persists the event and returns its database-initialized availability', async () => {
    await expect(service.create(input)).resolves.toEqual(event);
    expect(create).toHaveBeenCalledWith({ data: persistenceData });
  });

  it('preserves a supplied description', async () => {
    await service.create({ ...input, description: 'Outdoor show' });

    expect(create).toHaveBeenCalledWith({
      data: { ...persistenceData, description: 'Outdoor show' },
    });
  });

  it.each([
    ['past date', { eventDate: '2000-01-01T00:00:00.000Z' }],
    ['invalid date', { eventDate: 'invalid' }],
    ['price outside Decimal(12, 2)', { ticketPrice: 10_000_000_000 }],
    ['price with more than two decimal places', { ticketPrice: 0.001 }],
    ['seat count outside PostgreSQL INTEGER', { totalSeats: 2_147_483_648 }],
  ])('rejects %s before writing to Prisma', async (_label, overrides) => {
    await expect(
      service.create({ ...input, ...overrides }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('maps a unique constraint violation to a conflict', async () => {
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: Prisma.prismaVersion.client,
        meta: { target: ['eventCode'] },
      }),
    );

    await expect(service.create(input)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('propagates unexpected persistence failures', async () => {
    const error = new Error('Unexpected persistence failure');
    create.mockRejectedValue(error);

    await expect(service.create(input)).rejects.toBe(error);
  });

  describe('findById', () => {
    it('returns the complete event with one lookup by UUID', async () => {
      findUnique.mockResolvedValue(event);

      await expect(service.findById(event.id)).resolves.toEqual(event);
      expect(findUnique).toHaveBeenCalledTimes(1);
      expect(findUnique).toHaveBeenCalledWith({ where: { id: event.id } });
    });

    it('throws a not-found error for a UUID with no matching event', async () => {
      findUnique.mockResolvedValue(null);

      await expect(service.findById(event.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(findUnique).toHaveBeenCalledTimes(1);
    });

    it('does not misreport a database failure as a missing event or retry the query', async () => {
      const error = new Error('Unexpected persistence failure');
      findUnique.mockRejectedValue(error);

      await expect(service.findById(event.id)).rejects.toBe(error);
      expect(findUnique).toHaveBeenCalledTimes(1);
    });
  });
});
