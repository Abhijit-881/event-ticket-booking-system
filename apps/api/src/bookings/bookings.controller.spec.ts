import { NotImplementedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { BookingsController } from './bookings.controller';
import type { BookingsService } from './bookings.service';

describe('BookingsController', () => {
  it('uses the authenticated user ID and route event ID when forwarding tickets', async () => {
    const user = {
      id: '2f5d39a6-9068-4285-8152-4d69898027df',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      role: Role.USER,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const eventId = '897e852a-fc24-4131-9d26-b237034b671c';
    const book = jest.fn().mockRejectedValue(new NotImplementedException());
    const controller = new BookingsController({
      book,
    } as unknown as BookingsService);

    await expect(
      controller.book(eventId, { tickets: 2 }, {
        user,
      } as AuthenticatedRequest),
    ).rejects.toBeInstanceOf(NotImplementedException);
    expect(book).toHaveBeenCalledWith({ userId: user.id, eventId, tickets: 2 });
  });
});
