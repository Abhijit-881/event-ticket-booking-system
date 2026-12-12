import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BookingStatus, PrismaClient, Role, type Event } from '@prisma/client';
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

function getTestDatabaseUrl() {
  const localEnv = existsSync('.env')
    ? parseEnv(readFileSync('.env', 'utf8'))
    : {};
  const value = process.env.TEST_DATABASE_URL ?? localEnv.TEST_DATABASE_URL;
  if (!value)
    throw new Error(
      'TEST_DATABASE_URL must be configured for Seat addition tests',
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
      'Seat addition tests require the local PostgreSQL test database on port 5433',
    );
  }
  url.searchParams.set('connection_limit', '4');
  return url.href;
}

describe('POST /api/v1/events/:id/add-seats', () => {
  const prefix = `add-seats-${randomUUID()}`;
  const emails = ['first-admin', 'second-admin', 'buyer'].map(
    (account) => `${prefix}-${account}@example.invalid`,
  );
  const password = 'add-seats-e2e-password';
  let app: INestApplication<App>;
  let db: PrismaClient;
  let locker: PrismaClient;
  let verifiedTestDatabase = false;
  let firstAdmin: string;
  let secondAdmin: string;
  let buyer: string;
  let event: Event;

  async function login(email: string, role: Role) {
    await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({ name: 'Seat addition tester', email, password })
      .expect(201);
    if (role === Role.ADMIN) {
      await db.user.update({ where: { email }, data: { role } });
    }
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    const account = response.body as { accessToken: string; role: Role };
    expect(account.role).toBe(role);
    return account.accessToken;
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
      JWT_SECRET: randomUUID(),
      JWT_EXPIRES_IN_SECONDS: '120',
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    verifiedTestDatabase = true;

    [firstAdmin, secondAdmin, buyer] = await Promise.all([
      login(emails[0], Role.ADMIN),
      login(emails[1], Role.ADMIN),
      login(emails[2], Role.USER),
    ]);
  });

  beforeEach(async () => {
    if (!verifiedTestDatabase) return;
    event = await db.event.create({
      data: {
        eventCode: `${prefix}-${randomUUID()}`,
        name: 'Seat addition test event',
        description: '',
        venue: 'Civic Hall',
        category: 'Music',
        eventDate: new Date(Date.now() + 86_400_000),
        totalSeats: 10,
        ticketPrice: '19.95',
      },
    });
  });

  afterAll(async () => {
    try {
      if (verifiedTestDatabase) {
        const events = { eventCode: { startsWith: prefix } };
        await db.$transaction([
          db.booking.deleteMany({ where: { event: events } }),
          db.event.deleteMany({ where: events }),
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

  function addSeats(id: string, token?: string) {
    const attempt = request(app.getHttpServer()).post(
      `/api/v1/events/${id}/add-seats`,
    );
    return token ? attempt.set('Authorization', `Bearer ${token}`) : attempt;
  }

  function book(tickets: number) {
    return request(app.getHttpServer())
      .post(`/api/v1/events/${event.id}/book`)
      .set('Authorization', `Bearer ${buyer}`)
      .send({ tickets });
  }

  function readEvent() {
    return db.event.findUniqueOrThrow({ where: { id: event.id } });
  }

  function readBookings() {
    return db.booking.findMany({
      where: { eventId: event.id },
      orderBy: { id: 'asc' },
    });
  }

  async function expectInventory(totalSeats: number, availableSeats: number) {
    const current = await readEvent();
    const confirmed = (await readBookings())
      .filter(({ status }) => status === BookingStatus.CONFIRMED)
      .reduce((quantity, booking) => quantity + booking.quantity, 0);
    expect(current).toMatchObject({ totalSeats, availableSeats });
    expect(current.availableSeats).toBeGreaterThanOrEqual(0);
    expect(current.availableSeats).toBeLessThanOrEqual(current.totalSeats);
    expect(current.availableSeats + confirmed).toBe(current.totalSeats);
  }

  it('adds 50 seats and returns the updated event with an existing booking preserved', async () => {
    await book(2).expect(201);
    const bookings = await readBookings();
    expect(bookings).toHaveLength(1);

    const response = await addSeats(event.id, firstAdmin)
      .send({ seats: 50 })
      .expect(200);

    expect(response.body).toMatchObject({
      id: event.id,
      eventCode: event.eventCode,
      name: event.name,
      eventDate: event.eventDate.toISOString(),
      ticketPrice: '19.95',
      totalSeats: 60,
      availableSeats: 58,
    });
    await expectInventory(60, 58);
    await expect(readBookings()).resolves.toEqual(bookings);
  });

  it('requires authentication', async () => {
    const response = await addSeats(event.id).send({ seats: 50 });
    await expect(readEvent()).resolves.toEqual(event);
    expect(response.status).toBe(401);
  });

  it.each([{ seats: 50 }, { seats: 50, role: Role.ADMIN }])(
    'rejects an authenticated regular user with payload %j',
    async (body) => {
      const response = await addSeats(event.id, buyer).send(body);
      await expect(readEvent()).resolves.toEqual(event);
      expect(response.status).toBe(403);
    },
  );

  it.each([
    ['missing seats', {}],
    ['zero seats', { seats: 0 }],
    ['negative seats', { seats: -2 }],
    ['decimal seats', { seats: 1.5 }],
    ['string seats', { seats: '50' }],
    ['null seats', { seats: null }],
    ['array seats', { seats: [50] }],
    ['object seats', { seats: { count: 50 } }],
    ['integer overflow', { seats: 2_147_483_648 }],
    ['unexpected field', { seats: 50, availableSeats: 99 }],
  ])('rejects %s without changing the event', async (_label, body) => {
    const response = await addSeats(event.id, firstAdmin).send(body);
    await expect(readEvent()).resolves.toEqual(event);
    expect(response.status).toBe(400);
  });

  it('rejects an addition that would overflow the resulting event capacity', async () => {
    const nearLimit = await db.event.update({
      where: { id: event.id },
      data: { totalSeats: 2_147_483_647, availableSeats: 2_147_483_647 },
    });

    const response = await addSeats(event.id, firstAdmin).send({ seats: 1 });
    await expect(readEvent()).resolves.toEqual(nearLimit);
    expect(response.status).toBe(400);
  });

  it('returns the established UUID error for a malformed event ID', async () => {
    const response = await addSeats('invalid-id', firstAdmin).send({
      seats: 50,
    });
    await expect(readEvent()).resolves.toEqual(event);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      message: 'Validation failed (uuid is expected)',
    });
  });

  it('returns the established 404 for a nonexistent event', async () => {
    const response = await addSeats(randomUUID(), firstAdmin).send({
      seats: 50,
    });
    await expect(readEvent()).resolves.toEqual(event);
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ message: 'Event not found' });
  });

  it('preserves both additions when two administrators contend for the same event', async () => {
    await book(2).expect(201);
    const bookings = await readBookings();
    const { waitingPids, results } = await observeEventContention(
      db,
      locker,
      event.id,
      () => [
        addSeats(event.id, firstAdmin).send({ seats: 50 }),
        addSeats(event.id, secondAdmin).send({ seats: 20 }),
      ],
      3_500,
    );

    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    expect(new Set(waitingPids).size).toBeGreaterThanOrEqual(2);
    await expectInventory(80, 78);
    await expect(readBookings()).resolves.toEqual(bookings);
  });

  it('preserves occupied seats when a purchase and an addition contend', async () => {
    await book(2).expect(201);
    const [existing] = await readBookings();
    const { waitingPids, results } = await observeEventContention(
      db,
      locker,
      event.id,
      () => [addSeats(event.id, firstAdmin).send({ seats: 50 }), book(3)],
      3_500,
    );

    expect(results.map(({ status }) => status)).toEqual([200, 201]);
    expect(new Set(waitingPids).size).toBeGreaterThanOrEqual(2);
    await expectInventory(60, 55);
    const bookings = await readBookings();
    expect(bookings).toHaveLength(2);
    expect(bookings).toContainEqual(existing);
  });

  it('control: the PostgreSQL fault observes both capacity changes and rolls them back', async () => {
    await book(2).expect(201);
    const before = await readEvent();
    const bookings = await readBookings();
    const probe = await withBookingCommitFault(
      db,
      { addedTotalSeats: 60 },
      event.id,
      58,
      async () => {
        await expect(
          db.$transaction(async (tx) => {
            await tx.event.update({
              where: { id: event.id },
              data: {
                totalSeats: { increment: 50 },
                availableSeats: { increment: 50 },
              },
            });
          }),
        ).rejects.toThrow('Injected booking commit failure');
      },
    );
    expect(probe.observedBothWrites).toBe(true);
    await expect(readEvent()).resolves.toEqual(before);
    await expect(readBookings()).resolves.toEqual(bookings);
  });

  it('rolls back both inventory changes when the seat addition fails to commit', async () => {
    await book(2).expect(201);
    const before = await readEvent();
    const bookings = await readBookings();
    const probe = await withBookingCommitFault(
      db,
      { addedTotalSeats: 60 },
      event.id,
      58,
      () => addSeats(event.id, firstAdmin).send({ seats: 50 }),
    );

    await expect(readEvent()).resolves.toEqual(before);
    await expect(readBookings()).resolves.toEqual(bookings);
    expect(probe.result.status).toBe(500);
    expect(probe.observedBothWrites).toBe(true);
  });
});
