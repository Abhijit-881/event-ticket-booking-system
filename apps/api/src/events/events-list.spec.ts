import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from './events.service';

describe('EventsService.listUpcoming', () => {
  const now = new Date('2030-07-01T12:00:00.000Z');
  const events = [{ id: 'first-event' }];
  const findMany = jest.fn();
  const count = jest.fn();
  const transaction = jest.fn();
  let service: EventsService;

  beforeEach(async () => {
    jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
    findMany.mockReset();
    count.mockReset();
    transaction.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        EventsService,
        {
          provide: PrismaService,
          useValue: { event: { findMany, count }, $transaction: transaction },
        },
      ],
    }).compile();
    service = module.get(EventsService);
  });

  afterEach(() => jest.restoreAllMocks());

  it('uses the same exclusive cutoff for the ordered page and its total', async () => {
    const findOperation = Promise.resolve(events);
    const countOperation = Promise.resolve(5);
    findMany.mockReturnValue(findOperation);
    count.mockReturnValue(countOperation);
    transaction.mockResolvedValue([events, 5]);

    await expect(service.listUpcoming({ page: 2, limit: 2 })).resolves.toEqual({
      data: events,
      meta: { total: 5, page: 2, limit: 2, totalPages: 3 },
    });
    const where = { eventDate: { gt: now } };
    expect(findMany).toHaveBeenCalledWith({
      where,
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
      skip: 2,
      take: 2,
    });
    expect(count).toHaveBeenCalledWith({ where });
    expect(transaction).toHaveBeenCalledWith([findOperation, countOperation], {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  });

  it('returns an empty list and zero pages when there are no upcoming events', async () => {
    transaction.mockResolvedValue([[], 0]);

    await expect(service.listUpcoming({ page: 1, limit: 20 })).resolves.toEqual(
      {
        data: [],
        meta: { total: 0, page: 1, limit: 20, totalPages: 0 },
      },
    );
  });

  it('rejects offsets outside Prisma’s integer range before querying', async () => {
    await expect(
      service.listUpcoming({ page: 2_147_483_648, limit: 100 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });
});
