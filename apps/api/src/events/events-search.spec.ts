import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { EventsService } from './events.service';

describe('EventsService.search', () => {
  const findMany = jest.fn();
  const count = jest.fn();
  const transaction = jest.fn();
  const service = new EventsService({
    event: { findMany, count },
    $transaction: transaction,
  } as unknown as PrismaService);
  const pagination = { page: 2, limit: 10 };

  beforeEach(() => {
    jest.clearAllMocks();
    transaction.mockResolvedValue([[], 21]);
  });

  it('combines literal case-insensitive text, exact category, dates, and Decimal bounds', async () => {
    await expect(
      service.search({
        ...pagination,
        name: 'Jazz%',
        venue: 'Hall_',
        category: 'Music',
        startDate: '2090-05-01',
        endDate: '2090-05-02',
        minPrice: '0.10',
        maxPrice: '123.456',
      }),
    ).resolves.toEqual({
      data: [],
      meta: { total: 21, page: 2, limit: 10, totalPages: 3 },
    });

    const where = {
      name: { contains: 'Jazz\\%', mode: 'insensitive' },
      venue: { contains: 'Hall\\_', mode: 'insensitive' },
      category: 'Music',
      eventDate: {
        gte: new Date('2090-05-01T00:00:00Z'),
        lte: new Date('2090-05-02T23:59:59.999Z'),
      },
      ticketPrice: {
        gte: new Prisma.Decimal('0.10'),
        lte: new Prisma.Decimal('123.456'),
      },
    };
    expect(findMany).toHaveBeenCalledWith({
      where,
      orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
      skip: 10,
      take: 10,
    });
    expect(count).toHaveBeenCalledWith({ where });
  });

  it('uses the existing listing when no filters are present', async () => {
    const list = jest.spyOn(service, 'listUpcoming');
    try {
      await service.search(pagination);
      expect(list).toHaveBeenCalledWith(pagination);
    } finally {
      list.mockRestore();
    }
  });

  it.each([
    { startDate: '2090-02-30' },
    { startDate: '2090-05-03', endDate: '2090-05-02' },
    { minPrice: 'NaN' },
    { minPrice: '0.30000000000000001', maxPrice: '0.3' },
  ])(
    'rejects invalid or reversed ranges before querying: %j',
    async (filters) => {
      await expect(
        service.search({ ...pagination, ...filters }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
    },
  );
});
