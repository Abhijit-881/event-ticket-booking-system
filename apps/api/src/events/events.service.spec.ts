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
  const update = jest.fn<Promise<Event>, [Prisma.EventUpdateArgs]>();
  const remove = jest.fn<Promise<{ id: string }>, [Prisma.EventDeleteArgs]>();
  let service: EventsService;

  beforeEach(async () => {
    create.mockReset().mockResolvedValue(event);
    findUnique.mockReset();
    update.mockReset().mockResolvedValue(event);
    remove.mockReset().mockResolvedValue({ id: event.id });
    const module = await Test.createTestingModule({
      providers: [
        EventsService,
        {
          provide: PrismaService,
          useValue: { event: { create, findUnique, update, delete: remove } },
        },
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

  describe('update', () => {
    it('persists only supplied fields and returns the updated event', async () => {
      const updated = { ...event, name: 'New name', description: '' };
      update.mockResolvedValue(updated);

      await expect(
        service.update(event.id, { name: updated.name, description: '' }),
      ).resolves.toEqual(updated);
      expect(update).toHaveBeenCalledWith({
        where: { id: event.id },
        data: { name: updated.name, description: '' },
      });
    });

    it.each([
      ['an empty patch', {}],
      ['a past date', { eventDate: '2000-01-01T00:00:00Z' }],
      ['a price with too many decimal places', { ticketPrice: 1.001 }],
      ['a capacity outside the database range', { totalSeats: 2_147_483_648 }],
    ])('rejects %s before writing', async (_label, patch) => {
      await expect(service.update(event.id, patch)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(update).not.toHaveBeenCalled();
    });

    it('maps a missing event to 404', async () => {
      update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Record not found', {
          code: 'P2025',
          clientVersion: Prisma.prismaVersion.client,
        }),
      );

      await expect(
        service.update(event.id, { name: 'New name' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('maps a duplicate event code to 409', async () => {
      update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: Prisma.prismaVersion.client,
          meta: { target: ['eventCode'] },
        }),
      );

      await expect(
        service.update(event.id, { eventCode: 'DUPLICATE' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('remove', () => {
    it('deletes directly by ID and returns no event payload', async () => {
      await expect(service.remove(event.id)).resolves.toBeUndefined();
      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith({
        where: { id: event.id },
        select: { id: true },
      });
      expect(findUnique).not.toHaveBeenCalled();
    });

    it.each([
      ['P2025', NotFoundException],
      ['P2003', ConflictException],
    ] as const)(
      'maps Prisma %s to the expected HTTP exception',
      async (code, exception) => {
        remove.mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError('Deletion rejected', {
            code,
            clientVersion: Prisma.prismaVersion.client,
          }),
        );

        await expect(service.remove(event.id)).rejects.toBeInstanceOf(
          exception,
        );
      },
    );

    it('propagates unexpected persistence errors', async () => {
      const error = new Error('Unexpected persistence failure');
      remove.mockRejectedValue(error);

      await expect(service.remove(event.id)).rejects.toBe(error);
    });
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
