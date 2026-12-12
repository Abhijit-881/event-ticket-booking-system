import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BookingStatus,
  PrismaClient,
  Role,
  type Booking,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { openVerifiedFixtureDatabase } from './helpers/verified-fixture-database';
import {
  observeEventContention,
  withBookingCommitFault,
} from './helpers/booking-postgres';
jest.mock('@nestjs/observe', () => ({
  createObserveModule: () => ({
    ObserveModule: { forRoot: () => ({ module: class TestObserveModule {} }) },
  }),
}));

jest.setTimeout(20_000);

type Buyer = { id: string; token: string };

function getTestDatabaseUrl() {
  const localEnv = existsSync('.env')
    ? parseEnv(readFileSync('.env', 'utf8'))
    : {};
  const value = process.env.TEST_DATABASE_URL ?? localEnv.TEST_DATABASE_URL;
  if (!value)
    throw new Error(
      'TEST_DATABASE_URL must be configured for Cancellation tests',
    );

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('TEST_DATABASE_URL is invalid');
  }
  if (
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.port !== '5433' ||
    url.pathname !== '/event_ticket_booking_test' ||
    (url.searchParams.get('schema') ?? 'public') !== 'public'
  ) {
    throw new Error(
      'Cancellation tests require the local PostgreSQL test database on port 5433',
    );
  }
  return url.href;
}

describe('POST /api/v1/bookings/:id/cancel', () => {
  const prefix = `cancel-booking-${randomUUID()}`;
  const emails = ['owner', 'other'].map(
    (buyer) => `${prefix}-${buyer}@example.invalid`,
  );
  const password = 'cancellation-test-password';
  let app: INestApplication<App>;
  let db: PrismaClient;
  let locker: PrismaClient;
  let verifiedTestDatabase = false;
  let owner: Buyer;
  let other: Buyer;
  let eventId: string;
  let booking: Booking;

  async function registerBuyer(email: string): Promise<Buyer> {
    await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({ name: 'Cancellation tester', email, password })
      .expect(201);
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const { id, accessToken, role } = response.body as {
      id: string;
      accessToken: string;
      role: Role;
    };
    expect(role).toBe(Role.USER);
    expect(accessToken).toEqual(expect.any(String));
    return { id, token: accessToken };
  }

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    db = await openVerifiedFixtureDatabase(url);
    await expect(db.$queryRaw`
      SELECT current_database() AS name, inet_server_port() AS port,
             to_regclass('public."Booking"') IS NOT NULL AS "hasBooking"
    `).resolves.toEqual([
      { name: 'event_ticket_booking_test', port: 5433, hasBooking: true },
    ]);
    locker = await openVerifiedFixtureDatabase(url);

    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'test',
      TEST_DATABASE_URL: url,
      JWT_SECRET: 'cancellation-e2e-only-signing-key',
      JWT_EXPIRES_IN_SECONDS: '120',
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    verifiedTestDatabase = true;

    [owner, other] = await Promise.all(emails.map(registerBuyer));
  });

  beforeEach(async () => {
    if (!verifiedTestDatabase) return;
    const event = await db.event.create({
      data: {
        eventCode: `${prefix}-${randomUUID()}`,
        name: 'Cancellation test event',
        description: '',
        venue: 'Civic Hall',
        category: 'Music',
        eventDate: new Date(Date.now() + 86_400_000),
        totalSeats: 20,
        ticketPrice: '19.95',
      },
    });
    eventId = event.id;
    const response = await request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/book`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ tickets: 2 })
      .expect(201);
    booking = await db.booking.findUniqueOrThrow({
      where: { id: (response.body as { id: string }).id },
    });
    expect(booking).toMatchObject({
      userId: owner.id,
      status: BookingStatus.CONFIRMED,
    });
  });

  afterAll(async () => {
    try {
      if (verifiedTestDatabase) {
        await db.$transaction([
          db.booking.deleteMany({
            where: { event: { eventCode: { startsWith: prefix } } },
          }),
          db.event.deleteMany({ where: { eventCode: { startsWith: prefix } } }),
          db.user.deleteMany({ where: { email: { in: emails } } }),
        ]);
      }
    } finally {
      await Promise.all([
        app?.close(),
        db?.$disconnect(),
        locker?.$disconnect(),
      ]);
      jest.restoreAllMocks();
    }
  });

  function cancel(id: string, buyer?: Buyer) {
    const attempt = request(app.getHttpServer()).post(
      `/api/v1/bookings/${id}/cancel`,
    );
    return buyer
      ? attempt.set('Authorization', `Bearer ${buyer.token}`)
      : attempt;
  }

  async function expectBookingUnchanged() {
    await expect(
      db.booking.findUnique({ where: { id: booking.id } }),
    ).resolves.toEqual(booking);
  }

  const notFound = {
    statusCode: 404,
    message: 'Booking not found',
    error: 'Not Found',
  };

  it('returns the updated booking and persists CANCELLED for its owner', async () => {
    const response = await cancel(booking.id, owner).expect(200);

    expect(response.body).toMatchObject({
      id: booking.id,
      bookingCode: booking.bookingCode,
      eventId,
      status: BookingStatus.CANCELLED,
    });
    expect(response.body).not.toHaveProperty('error');
    expect(response.body).not.toHaveProperty('stack');
    await expect(
      db.booking.findUnique({ where: { id: booking.id } }),
    ).resolves.toMatchObject({ status: BookingStatus.CANCELLED });
  });

  it('requires authentication', async () => {
    await cancel(booking.id).expect(401);
    await expectBookingUnchanged();
  });

  it('rejects malformed booking IDs with the existing UUID validation error', async () => {
    const response = await cancel('invalid-id', owner).expect(400);
    expect(response.body).toMatchObject({
      statusCode: 400,
      message: 'Validation failed (uuid is expected)',
    });
    await expectBookingUnchanged();
  });

  it('returns the standard not-found response for an unknown booking ID', async () => {
    await cancel(randomUUID(), owner).expect(404, notFound);
    await expectBookingUnchanged();
  });

  it('conceals another buyer’s booking and leaves it unchanged', async () => {
    await cancel(booking.id, other).expect(404, notFound);
    await expectBookingUnchanged();
  });

  it('does not let a client-supplied userId override the authenticated buyer', async () => {
    await cancel(booking.id, other)
      .query({ userId: owner.id })
      .expect(404, notFound);
    await expectBookingUnchanged();
  });

  async function expectInventory(availableSeats: number) {
    const event = await db.event.findUniqueOrThrow({ where: { id: eventId } });
    const confirmed = await db.booking.aggregate({
      where: { eventId, status: BookingStatus.CONFIRMED },
      _sum: { quantity: true },
    });
    expect(event.availableSeats).toBe(availableSeats);
    expect(event.availableSeats).toBeGreaterThanOrEqual(0);
    expect(event.availableSeats).toBeLessThanOrEqual(event.totalSeats);
    expect(event.availableSeats + (confirmed._sum.quantity ?? 0)).toBe(
      event.totalSeats,
    );
  }

  it('restores only the persisted quantity, even when the caller supplies other amounts', async () => {
    await expectInventory(18);
    await cancel(booking.id, owner)
      .send({ quantity: 99, tickets: 99, availableSeats: 99 })
      .expect(200);
    await expectInventory(20);
  });

  it('rolls back restoration and the status update after a database commit failure', async () => {
    const probe = await withBookingCommitFault(
      db,
      'seat restoration',
      eventId,
      20,
      () => cancel(booking.id, owner),
    );

    expect(probe.result.status).toBe(500);
    expect(probe.result.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(probe.observedBothWrites).toBe(true);
    await expectBookingUnchanged();
    await expectInventory(18);
  });

  it('restores seats only once when two independent cancellations contend', async () => {
    const { waitingPids, results } = await observeEventContention(
      db,
      locker,
      eventId,
      () => [cancel(booking.id, owner), cancel(booking.id, owner)],
    );

    expect(new Set(waitingPids).size).toBeGreaterThanOrEqual(2);
    const statuses = results.map(({ status }) => status);
    expect(statuses).toContain(200);
    expect(statuses.every((status) => status === 200 || status === 409)).toBe(
      true,
    );
    await expect(
      db.booking.findUnique({ where: { id: booking.id } }),
    ).resolves.toMatchObject({ status: BookingStatus.CANCELLED });
    await expectInventory(20);
  });

  it('preserves inventory when a booking and a cancellation contend', async () => {
    const { waitingPids, results } = await observeEventContention(
      db,
      locker,
      eventId,
      () => [
        cancel(booking.id, owner),
        request(app.getHttpServer())
          .post(`/api/v1/events/${eventId}/book`)
          .set('Authorization', `Bearer ${other.token}`)
          .send({ tickets: 3 }),
      ],
      3_500,
    );

    expect(new Set(waitingPids).size).toBeGreaterThanOrEqual(2);
    expect(results.map(({ status }) => status)).toEqual([200, 201]);
    await expectInventory(17);
  });

  describe('duplicate cancellation response', () => {
    it('returns 409 on an owner retry and preserves the first cancellation', async () => {
      const where = { id: eventId };
      const before = await db.event.findUniqueOrThrow({ where });
      await expectInventory(18);

      const first = await cancel(booking.id, owner).expect(200);
      expect(first.body).toMatchObject({
        id: booking.id,
        status: BookingStatus.CANCELLED,
      });
      const afterFirst = await db.event.findUniqueOrThrow({ where });
      expect(afterFirst).toMatchObject({
        availableSeats: before.availableSeats + booking.quantity,
        totalSeats: before.totalSeats,
      });

      const repeated = await cancel(booking.id, owner);

      await expect(
        db.booking.findUniqueOrThrow({ where: { id: booking.id } }),
      ).resolves.toMatchObject({ status: BookingStatus.CANCELLED });
      await expect(db.event.findUniqueOrThrow({ where })).resolves.toEqual(
        afterFirst,
      );
      await expectInventory(20);
      expect(repeated.status).toBe(409);
    });

    it('returns the same 404 for another buyer retrying a cancelled or missing booking', async () => {
      await cancel(booking.id, owner).expect(200);
      const cancelled = await db.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });

      await cancel(booking.id, other).expect(404, notFound);
      await cancel(randomUUID(), other).expect(404, notFound);

      await expect(
        db.booking.findUniqueOrThrow({ where: { id: booking.id } }),
      ).resolves.toEqual(cancelled);
      await expectInventory(20);
    });
  });

  describe('Step 5 cancellation rules', () => {
    it.each([
      {
        label: 'one millisecond before the event starts',
        offset: 1,
        status: 200,
      },
      { label: 'at the exact event start', offset: 0, status: 409 },
      {
        label: 'one millisecond after the event starts',
        offset: -1,
        status: 409,
      },
    ])('$label returns $status', async ({ offset, status }) => {
      const now = Date.now();
      const zoneOffsetMs = 330 * 60_000;
      const eventDate = new Date(now + offset + zoneOffsetMs)
        .toISOString()
        .replace('Z', '+05:30');
      await db.event.update({ where: { id: eventId }, data: { eventDate } });

      // Freeze the application clock only for the request, leaving database and I/O timers real.
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
      try {
        const response = await cancel(booking.id, owner);
        expect(response.status).toBe(status);
        if (status === 409) {
          expect(response.body).toMatchObject({
            statusCode: 409,
            message: 'Event has already started',
          });
        }
      } finally {
        clock.mockRestore();
      }

      if (status === 409) {
        await expectBookingUnchanged();
        await expectInventory(18);
      } else {
        await expect(
          db.booking.findUnique({ where: { id: booking.id } }),
        ).resolves.toMatchObject({ status: BookingStatus.CANCELLED });
        await expectInventory(20);
      }
    });

    it('returns a conflict on retry without changing the booking or inventory', async () => {
      const first = await cancel(booking.id, owner).expect(200);
      expect(first.body).toMatchObject({
        id: booking.id,
        status: BookingStatus.CANCELLED,
      });
      const eventAfterFirst = await db.event.findUniqueOrThrow({
        where: { id: eventId },
      });
      await expectInventory(20);

      await cancel(booking.id, owner).expect(409);

      await expect(
        db.booking.findUnique({ where: { id: booking.id } }),
      ).resolves.toMatchObject({
        status: BookingStatus.CANCELLED,
        updatedAt: new Date((first.body as { updatedAt: string }).updatedAt),
      });
      await expect(
        db.event.findUniqueOrThrow({ where: { id: eventId } }),
      ).resolves.toEqual(eventAfterFirst);
      await expectInventory(20);
    });
  });
});
