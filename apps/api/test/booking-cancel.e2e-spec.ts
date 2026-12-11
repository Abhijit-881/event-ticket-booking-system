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
    db = new PrismaClient({ datasourceUrl: url });
    await expect(db.$queryRaw`
      SELECT current_database() AS name, inet_server_port() AS port,
             to_regclass('public."Booking"') IS NOT NULL AS "hasBooking"
    `).resolves.toEqual([
      { name: 'event_ticket_booking_test', port: 5433, hasBooking: true },
    ]);
    verifiedTestDatabase = true;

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

    [owner, other] = await Promise.all(emails.map(registerBuyer));
    const event = await db.event.create({
      data: {
        eventCode: prefix,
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
  });

  beforeEach(async () => {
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
          db.booking.deleteMany({ where: { event: { eventCode: prefix } } }),
          db.event.deleteMany({ where: { eventCode: prefix } }),
          db.user.deleteMany({ where: { email: { in: emails } } }),
        ]);
      }
    } finally {
      await Promise.all([app?.close(), db?.$disconnect()]);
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
});
