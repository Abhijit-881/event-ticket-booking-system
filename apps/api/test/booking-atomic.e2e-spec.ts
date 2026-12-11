import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BookingStatus, PrismaClient, Role, type Event } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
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
    throw new Error('TEST_DATABASE_URL must be configured for booking tests');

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
      'Booking tests require the local PostgreSQL test database on port 5433',
    );
  }
  url.searchParams.set('connection_limit', '4');
  return url.href;
}

describe('POST /api/v1/events/:id/book — atomic booking', () => {
  const prefix = `booking-atomic-${randomUUID()}`;
  const emails = [
    `${prefix}-first@example.invalid`,
    `${prefix}-second@example.invalid`,
  ];
  const password = 'booking-atomic-test-password';
  let app: INestApplication<App>;
  let db: PrismaClient;
  let locker: PrismaClient;
  let firstBuyer: Buyer;
  let secondBuyer: Buyer;
  let verifiedTestDatabase = false;

  async function registerBuyer(email: string): Promise<Buyer> {
    await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({ name: 'Atomic booking tester', email, password })
      .expect(201);
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const { id, accessToken, role } = login.body as {
      id: string;
      accessToken: string;
      role: Role;
    };
    expect(role).toBe(Role.USER);
    return { id, token: accessToken };
  }

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    db = new PrismaClient({ datasourceUrl: url });
    const [target] = await db.$queryRaw<
      { name: string; port: number; hasBooking: boolean }[]
    >`
      SELECT current_database() AS name, inet_server_port() AS port,
             to_regclass('public."Booking"') IS NOT NULL AS "hasBooking"
    `;
    expect(target).toEqual({
      name: 'event_ticket_booking_test',
      port: 5433,
      hasBooking: true,
    });
    verifiedTestDatabase = true;
    locker = new PrismaClient({ datasourceUrl: url });

    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'test',
      TEST_DATABASE_URL: url,
      JWT_SECRET: 'atomic-booking-e2e-only-signing-key',
      JWT_EXPIRES_IN_SECONDS: '120',
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    [firstBuyer, secondBuyer] = await Promise.all(emails.map(registerBuyer));
  });

  afterEach(async () => {
    if (!verifiedTestDatabase) return;
    const fixtureEvents = { eventCode: { startsWith: prefix } };
    await db.booking.deleteMany({ where: { event: fixtureEvents } });
    await db.event.deleteMany({ where: fixtureEvents });
  });

  afterAll(async () => {
    try {
      if (verifiedTestDatabase)
        await db.user.deleteMany({ where: { email: { in: emails } } });
    } finally {
      await Promise.all([
        app?.close(),
        db?.$disconnect(),
        locker?.$disconnect(),
      ]);
      jest.restoreAllMocks();
    }
  });

  function createEvent(
    totalSeats = 3,
    eventDate = new Date(Date.now() + 86_400_000),
  ) {
    return db.event.create({
      data: {
        eventCode: `${prefix}-${randomUUID()}`,
        name: 'Atomic booking event',
        description: '',
        venue: 'Civic Hall',
        category: 'Music',
        eventDate,
        totalSeats,
        ticketPrice: '20.00',
      },
    });
  }

  function book(eventId: string, tickets: number, buyer: Buyer = firstBuyer) {
    return request(app.getHttpServer())
      .post(`/api/v1/events/${eventId}/book`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ tickets });
  }

  async function expectNoBookingChange(event: Event) {
    await expect(
      db.booking.count({ where: { eventId: event.id } }),
    ).resolves.toBe(0);
    await expect(
      db.event.findUnique({ where: { id: event.id } }),
    ).resolves.toEqual(event);
  }

  it('creates a booking for the authenticated buyer and event, snapshots the price, and deducts seats', async () => {
    const event = await createEvent(5);
    await db.event.update({
      where: { id: event.id },
      data: { ticketPrice: '19.95' },
    });

    await book(event.id, 3).expect(201);

    const bookings = await db.booking.findMany({
      where: { eventId: event.id },
    });
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({
      userId: firstBuyer.id,
      eventId: event.id,
      quantity: 3,
      status: BookingStatus.CONFIRMED,
    });
    expect(bookings[0].ticketPrice.toFixed(2)).toBe('19.95');
    expect(bookings[0].totalAmount.toFixed(2)).toBe('59.85');
    await expect(
      db.event.findUnique({ where: { id: event.id } }),
    ).resolves.toMatchObject({
      availableSeats: 2,
      totalSeats: 5,
    });

    await db.event.update({
      where: { id: event.id },
      data: { ticketPrice: '29.95' },
    });
    const saved = await db.booking.findUniqueOrThrow({
      where: { id: bookings[0].id },
    });
    expect(saved.ticketPrice.toFixed(2)).toBe('19.95');
    expect(saved.totalAmount.toFixed(2)).toBe('59.85');
  });

  it('rejects insufficient seats without inserting a booking or changing the event', async () => {
    const event = await createEvent(1);
    const response = await book(event.id, 2).expect(409);
    expect(response.body).toMatchObject({
      message: 'Insufficient available seats',
    });
    await expectNoBookingChange(event);
  });

  it('rejects a past event without inserting a booking or changing the event', async () => {
    const event = await createEvent(3, new Date('2000-01-01T00:00:00Z'));
    const response = await book(event.id, 1).expect(409);
    expect(response.body).toMatchObject({
      message: 'Event has already started',
    });
    await expectNoBookingChange(event);
  });

  it('rejects a missing event without making a booking or changing other inventory', async () => {
    const event = await createEvent();
    const response = await book(randomUUID(), 1).expect(404);
    expect(response.body).toMatchObject({ message: 'Event not found' });
    await expect(
      db.booking.count({ where: { userId: firstBuyer.id } }),
    ).resolves.toBe(0);
    await expectNoBookingChange(event);
  });

  describe.each(['booking insertion', 'seat deduction'] as const)(
    '%s failure',
    (target) => {
      it('control: the PostgreSQL fault observes both writes and rolls the transaction back', async () => {
        const event = await createEvent();
        const probe = await withBookingCommitFault(
          db,
          target,
          event.id,
          1,
          async () => {
            await expect(
              db.$transaction(async (tx) => {
                await tx.booking.create({
                  data: {
                    bookingCode: `${prefix}-control-${randomUUID()}`,
                    userId: firstBuyer.id,
                    eventId: event.id,
                    quantity: 2,
                    ticketPrice: '20.00',
                    totalAmount: '40.00',
                  },
                });
                await tx.event.update({
                  where: { id: event.id },
                  data: { availableSeats: { decrement: 2 } },
                });
              }),
            ).rejects.toThrow();
          },
        );
        expect(probe.observedBothWrites).toBe(true);
        await expectNoBookingChange(event);
      });

      it('rolls back both the booking and the seat deduction when the API write fails', async () => {
        const event = await createEvent();
        const probe = await withBookingCommitFault(
          db,
          target,
          event.id,
          1,
          () => book(event.id, 2),
        );

        await expectNoBookingChange(event);
        expect(probe.result.status).toBe(500);
        expect(probe.observedBothWrites).toBe(true);
      });
    },
  );

  it('control: the event lock exposes two independent PostgreSQL waiters', async () => {
    const event = await createEvent(1);
    const apiDb = app.get(PrismaService);
    const waitForEvent = () => apiDb.$queryRaw<{ pid: number }[]>`
      SELECT pg_backend_pid() AS pid FROM "Event" WHERE id = ${event.id}::uuid FOR UPDATE
    `;
    const { waitingPids, results } = await observeEventContention(
      db,
      locker,
      event.id,
      () => [waitForEvent(), waitForEvent()],
    );

    const backendPids = results.map(([row]) => row.pid);
    expect(new Set(backendPids).size).toBe(2);
    expect(waitingPids).toEqual(expect.arrayContaining(backendPids));
  });

  it('allows only one of two competing buyers to book the last seat', async () => {
    const event = await createEvent(1);
    const buyers = [firstBuyer, secondBuyer];
    const { waitingPids, results } = await observeEventContention(
      db,
      locker,
      event.id,
      () => buyers.map((buyer) => book(event.id, 1, buyer)),
    );

    expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(new Set(waitingPids).size).toBeGreaterThanOrEqual(2);
    const winner = buyers[results.findIndex(({ status }) => status === 201)];
    const bookings = await db.booking.findMany({
      where: { eventId: event.id },
    });
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({
      userId: winner.id,
      eventId: event.id,
      quantity: 1,
    });
    await expect(
      db.event.findUnique({ where: { id: event.id } }),
    ).resolves.toMatchObject({
      totalSeats: 1,
      availableSeats: 0,
    });
  });
});
