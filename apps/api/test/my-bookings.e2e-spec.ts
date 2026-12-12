import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BookingStatus,
  PrismaClient,
  Role,
  type Booking,
  type Event,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { openVerifiedFixtureDatabase } from './helpers/verified-fixture-database';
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
      'TEST_DATABASE_URL must be configured for My Bookings tests',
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
      'My Bookings tests require the local PostgreSQL test database on port 5433',
    );
  }
  return url.href;
}

describe('GET /api/v1/bookings/me', () => {
  const path = '/api/v1/bookings/me';
  const prefix = `my-bookings-${randomUUID()}`;
  const emails = ['owner', 'other', 'empty'].map(
    (buyer) => `${prefix}-${buyer}@example.invalid`,
  );
  const password = 'my-bookings-test-password';
  let app: INestApplication<App>;
  let db: PrismaClient;
  let verifiedTestDatabase = false;
  let owner: Buyer;
  let other: Buyer;
  let empty: Buyer;
  let event: Event;
  let confirmed: Booking;
  let cancelled: Booking;
  let otherBooking: Booking;

  async function registerBuyer(email: string): Promise<Buyer> {
    await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({ name: 'Booking history tester', email, password })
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

    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'test',
      TEST_DATABASE_URL: url,
      JWT_SECRET: 'my-bookings-e2e-only-signing-key',
      JWT_EXPIRES_IN_SECONDS: '120',
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    verifiedTestDatabase = true;

    [owner, other, empty] = await Promise.all(emails.map(registerBuyer));
    event = await db.event.create({
      data: {
        eventCode: prefix,
        name: 'Booking history event',
        description: '',
        venue: 'Civic Hall',
        category: 'Music',
        eventDate: new Date(Date.now() + 86_400_000),
        totalSeats: 10,
        ticketPrice: '19.95',
      },
    });

    async function reserve(buyer: Buyer, tickets: number) {
      await request(app.getHttpServer())
        .post(`/api/v1/events/${event.id}/book`)
        .set('Authorization', `Bearer ${buyer.token}`)
        .send({ tickets })
        .expect(201);
      return db.booking.findFirstOrThrow({
        where: { userId: buyer.id, eventId: event.id, quantity: tickets },
      });
    }

    confirmed = await reserve(owner, 3);
    const toCancel = await reserve(owner, 2);
    otherBooking = await reserve(other, 1);
    [cancelled, event] = await db.$transaction([
      db.booking.update({
        where: { id: toCancel.id },
        data: { status: BookingStatus.CANCELLED },
      }),
      db.event.update({
        where: { id: event.id },
        data: { ticketPrice: '29.95', availableSeats: { increment: 2 } },
      }),
    ]);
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

  function myBookings(buyer: Buyer) {
    return request(app.getHttpServer())
      .get(path)
      .set('Authorization', `Bearer ${buyer.token}`);
  }

  function bookingDetails(booking: Booking, price: string, total: string) {
    return expect.objectContaining({
      id: booking.id,
      bookingCode: booking.bookingCode,
      eventId: event.id,
      event: expect.objectContaining({
        id: event.id,
        name: event.name,
        venue: event.venue,
        eventDate: event.eventDate.toISOString(),
      }),
      quantity: booking.quantity,
      ticketPrice: price,
      totalAmount: total,
      status: booking.status,
      createdAt: booking.createdAt.toISOString(),
    });
  }

  it('requires authentication', async () => {
    await request(app.getHttpServer()).get(path).expect(401);
  });

  it('returns only the authenticated buyer’s bookings, including cancelled bookings and stored prices', async () => {
    const response = await myBookings(owner).expect(200);

    expect(response.body).toHaveLength(2);
    expect(response.body).toEqual(
      expect.arrayContaining([
        bookingDetails(confirmed, '19.95', '59.85'),
        bookingDetails(cancelled, '19.95', '39.9'),
      ]),
    );
    expect(response.body).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: otherBooking.id }),
      ]),
    );
  });

  it('returns the other buyer’s own booking when they authenticate', async () => {
    const response = await myBookings(other).expect(200);

    expect(response.body).toEqual([
      bookingDetails(otherBooking, '19.95', '19.95'),
    ]);
  });

  it('prevents a query userId from overriding the authenticated buyer', async () => {
    const response = await myBookings(owner).query({ userId: other.id });

    expect([200, 400]).toContain(response.status);
    if (response.status === 400) {
      expect(response.body).toMatchObject({ statusCode: 400 });
      expect(response.body).not.toHaveProperty('data');
      return;
    }
    expect(response.body).toHaveLength(2);
    expect(response.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: confirmed.id }),
        expect.objectContaining({ id: cancelled.id }),
      ]),
    );
  });

  it('returns an empty collection for an authenticated buyer without bookings', async () => {
    const response = await myBookings(empty).expect(200);

    expect(response.body).toEqual([]);
  });
});
