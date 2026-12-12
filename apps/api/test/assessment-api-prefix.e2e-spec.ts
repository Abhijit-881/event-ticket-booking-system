import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BookingStatus, Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

jest.mock('@nestjs/observe', () => ({
  createObserveModule: () => ({
    ObserveModule: { forRoot: () => ({ module: class TestObserveModule {} }) },
  }),
}));

function getTestDatabaseUrl() {
  const localEnv = existsSync('.env')
    ? parseEnv(readFileSync('.env', 'utf8'))
    : {};
  const value = process.env.TEST_DATABASE_URL ?? localEnv.TEST_DATABASE_URL;
  const url = URL.parse(value ?? '');
  if (
    !url ||
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.port !== '5433' ||
    url.pathname !== '/event_ticket_booking_test' ||
    (url.searchParams.get('schema') ?? 'public') !== 'public'
  ) {
    throw new Error(
      'Assessment route tests require the local PostgreSQL test database on port 5433',
    );
  }
  return url.href;
}

describe('Assessment API prefix compatibility', () => {
  const tag = `assessment-prefix-${randomUUID()}`;
  const emails = [
    `${tag}-admin@example.invalid`,
    `${tag}-buyer@example.invalid`,
  ];
  const password = 'assessment-prefix-test-password';
  const eventData = {
    name: `Assessment route concert ${tag}`,
    venue: 'Civic Hall',
    category: 'Music',
    ticketPrice: 19.95,
    totalSeats: 10,
  };
  let app: INestApplication<App>;
  let db: PrismaService;
  let databaseVerified = false;
  let adminToken: string;
  let buyerToken: string;
  let buyerId: string;

  function api() {
    return request(app.getHttpServer());
  }

  beforeAll(async () => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'test',
      TEST_DATABASE_URL: getTestDatabaseUrl(),
      JWT_SECRET: randomUUID(),
      JWT_EXPIRES_IN_SECONDS: '120',
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    db = app.get(PrismaService);
    await expect(db.$queryRaw`
      SELECT current_database() AS name, inet_server_port() AS port,
             to_regclass('public."Booking"') IS NOT NULL AS "hasBooking"
    `).resolves.toEqual([
      { name: 'event_ticket_booking_test', port: 5433, hasBooking: true },
    ]);
    databaseVerified = true;

    for (const email of emails) {
      await api()
        .post('/api/v1/users/register')
        .send({ name: 'Route Tester', email, password })
        .expect(201);
    }
    await db.user.update({
      where: { email: emails[0] },
      data: { role: Role.ADMIN },
    });
    const admin = await api()
      .post('/api/v1/auth/login')
      .send({ email: emails[0], password })
      .expect(200);
    const buyer = await api()
      .post('/api/v1/auth/login')
      .send({ email: emails[1], password })
      .expect(200);
    adminToken = (admin.body as { accessToken: string }).accessToken;
    ({ id: buyerId, accessToken: buyerToken } = buyer.body as {
      id: string;
      accessToken: string;
    });
  });

  afterAll(async () => {
    try {
      if (databaseVerified) {
        const events = { eventCode: { startsWith: tag } };
        await db.$transaction([
          db.booking.deleteMany({ where: { event: events } }),
          db.event.deleteMany({ where: events }),
          db.user.deleteMany({ where: { email: { in: emails } } }),
        ]);
      }
    } finally {
      await app?.close();
      jest.restoreAllMocks();
    }
  });

  function eventPayload() {
    return {
      ...eventData,
      eventCode: `${tag}-${randomUUID()}`,
      eventDate: new Date(Date.now() + 86_400_000).toISOString(),
    };
  }

  function createEvent() {
    return db.event.create({ data: { ...eventPayload(), description: '' } });
  }

  async function bookFixture(eventId: string) {
    const response = await api()
      .post(`/api/v1/events/${eventId}/book`)
      .auth(buyerToken, { type: 'bearer' })
      .send({ tickets: 2 })
      .expect(201);
    return (response.body as { id: string }).id;
  }

  describe('Event deletion preserves booking history', () => {
    it.each([
      { status: BookingStatus.CONFIRMED, availableSeats: 8 },
      { status: BookingStatus.CANCELLED, availableSeats: 10 },
    ])(
      'preserves the event, booking and inventory for a $status booking',
      async ({ status, availableSeats }) => {
        const event = await createEvent();
        const bookingId = await bookFixture(event.id);
        if (status === BookingStatus.CANCELLED) {
          await api()
            .post(`/api/v1/bookings/${bookingId}/cancel`)
            .auth(buyerToken, { type: 'bearer' })
            .expect(200);
        }

        const eventWhere = { id: event.id };
        const bookingWhere = { eventId: event.id };
        const beforeEvent = await db.event.findUniqueOrThrow({
          where: eventWhere,
        });
        const beforeBookings = await db.booking.findMany({
          where: bookingWhere,
        });
        expect(beforeEvent).toMatchObject({ totalSeats: 10, availableSeats });
        expect(beforeBookings).toHaveLength(1);
        expect(beforeBookings[0]).toMatchObject({
          id: bookingId,
          userId: buyerId,
          quantity: 2,
          status,
        });

        await api()
          .delete(`/api/v1/events/${event.id}`)
          .auth(adminToken, { type: 'bearer' })
          .expect(409);

        await expect(
          db.event.findUnique({ where: eventWhere }),
        ).resolves.toEqual(beforeEvent);
        await expect(
          db.booking.findMany({ where: bookingWhere }),
        ).resolves.toEqual(beforeBookings);
      },
    );
  });

  describe.each(['/api', '/api/v1'])('%s', (prefix) => {
    it('POST /auth/login returns the user and an access token', async () => {
      const response = await api()
        .post(`${prefix}/auth/login`)
        .send({ email: emails[1], password })
        .expect(200);
      expect(response.body).toEqual({
        id: buyerId,
        email: emails[1],
        name: 'Route Tester',
        role: Role.USER,
        createdAt: expect.any(String),
        accessToken: expect.any(String),
      });
    });

    it('POST /events creates and returns an event as admin', async () => {
      const payload = eventPayload();
      const response = await api()
        .post(`${prefix}/events`)
        .auth(adminToken, { type: 'bearer' })
        .send(payload)
        .expect(201);
      const saved = await db.event.findUniqueOrThrow({
        where: { eventCode: payload.eventCode },
      });
      expect(response.body).toMatchObject({
        ...payload,
        id: saved.id,
        ticketPrice: '19.95',
        availableSeats: 10,
      });
      expect(saved.availableSeats).toBe(10);
    });

    it('GET /events returns the existing upcoming list contract', async () => {
      const existing = await api()
        .get('/api/v1/events')
        .auth(buyerToken, { type: 'bearer' })
        .expect(200);
      const response = await api()
        .get(`${prefix}/events`)
        .auth(buyerToken, { type: 'bearer' })
        .expect(200);
      expect(response.body).toEqual(existing.body);
    });

    it('GET /events/search returns the same matching event and metadata', async () => {
      const event = await createEvent();
      const query = { name: event.name, venue: event.venue };
      const existing = await api()
        .get('/api/v1/events/search')
        .auth(buyerToken, { type: 'bearer' })
        .query(query)
        .expect(200);
      const response = await api()
        .get(`${prefix}/events/search`)
        .auth(buyerToken, { type: 'bearer' })
        .query(query)
        .expect(200);
      expect(response.body).toEqual(existing.body);
      expect(response.body).toMatchObject({
        data: expect.arrayContaining([
          expect.objectContaining({ id: event.id }),
        ]),
      });
    });

    it('PUT /events/:id replaces the event and returns its new capacity as admin', async () => {
      const event = await createEvent();
      const payload = {
        ...eventPayload(),
        name: 'Updated concert',
        totalSeats: 12,
      };
      const response = await api()
        .put(`${prefix}/events/${event.id}`)
        .auth(adminToken, { type: 'bearer' })
        .send(payload)
        .expect(200);
      expect(response.body).toMatchObject({
        id: event.id,
        name: payload.name,
        totalSeats: 12,
        availableSeats: 12,
      });
      await expect(
        db.event.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        name: payload.name,
        totalSeats: 12,
        availableSeats: 12,
      });
    });

    it('DELETE /events/:id removes an event and returns an empty 204 as admin', async () => {
      const event = await createEvent();
      await api()
        .delete(`${prefix}/events/${event.id}`)
        .auth(adminToken, { type: 'bearer' })
        .expect(204)
        .expect('');
      await expect(
        db.event.findUnique({ where: { id: event.id } }),
      ).resolves.toBeNull();
    });

    it('POST /events/:id/book purchases tickets at the stored price', async () => {
      const event = await createEvent();
      const response = await api()
        .post(`${prefix}/events/${event.id}/book`)
        .auth(buyerToken, { type: 'bearer' })
        .send({ tickets: 2 })
        .expect(201);
      expect(response.body).toMatchObject({
        userId: buyerId,
        eventId: event.id,
        quantity: 2,
        ticketPrice: '19.95',
        totalAmount: '39.9',
        status: 'CONFIRMED',
      });
      await expect(
        db.event.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({ availableSeats: 8 });
    });

    it('POST /events/:id/add-seats increases capacity while preserving occupied seats', async () => {
      const event = await createEvent();
      await bookFixture(event.id);
      const response = await api()
        .post(`${prefix}/events/${event.id}/add-seats`)
        .auth(adminToken, { type: 'bearer' })
        .send({ seats: 50 })
        .expect(200);
      expect(response.body).toMatchObject({
        id: event.id,
        totalSeats: 60,
        availableSeats: 58,
      });
      await expect(
        db.event.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({ totalSeats: 60, availableSeats: 58 });
    });

    it('GET /bookings/me returns the same authenticated booking history', async () => {
      const event = await createEvent();
      const id = await bookFixture(event.id);
      const existing = await api()
        .get('/api/v1/bookings/me')
        .auth(buyerToken, { type: 'bearer' })
        .expect(200);
      const response = await api()
        .get(`${prefix}/bookings/me`)
        .auth(buyerToken, { type: 'bearer' })
        .expect(200);
      expect(response.body).toEqual(existing.body);
      expect(response.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id, eventId: event.id }),
        ]),
      );
    });

    it('POST /bookings/:id/cancel cancels the owner booking and restores its seats', async () => {
      const event = await createEvent();
      const id = await bookFixture(event.id);
      const response = await api()
        .post(`${prefix}/bookings/${id}/cancel`)
        .auth(buyerToken, { type: 'bearer' })
        .expect(200);
      expect(response.body).toMatchObject({
        id,
        userId: buyerId,
        status: 'CANCELLED',
      });
      await expect(
        db.booking.findUnique({ where: { id } }),
      ).resolves.toMatchObject({ status: 'CANCELLED' });
      await expect(
        db.event.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({ availableSeats: 10 });
    });
  });

  it.each([
    {
      method: 'post',
      path: '/auth/login',
      body: { email: 'invalid' },
      status: 400,
    },
    { method: 'post', path: '/events', body: {}, status: 400 },
    { method: 'get', path: '/events?page=0', status: 400 },
    { method: 'get', path: '/events/search?minPrice=-1', status: 400 },
    { method: 'put', path: '/events/invalid-id', body: {}, status: 400 },
    { method: 'delete', path: '/events/invalid-id', status: 400 },
    {
      method: 'post',
      path: '/events/:id/book',
      body: { tickets: 0 },
      status: 400,
    },
    {
      method: 'post',
      path: '/events/:id/add-seats',
      body: { seats: 0 },
      status: 400,
    },
    { method: 'get', path: '/bookings/me', unauthenticated: true, status: 401 },
    { method: 'post', path: '/bookings/invalid-id/cancel', status: 400 },
  ] as const)(
    '$method /api$path matches the existing error response',
    async (sample) => {
      const event = sample.path.includes(':id')
        ? await createEvent()
        : undefined;
      const path = event ? sample.path.replace(':id', event.id) : sample.path;
      function send(prefix: string) {
        const attempt = api()[sample.method](prefix + path);
        if (!('unauthenticated' in sample))
          attempt.auth(adminToken, { type: 'bearer' });
        return 'body' in sample ? attempt.send(sample.body) : attempt;
      }
      const control = await send('/api/v1').expect(sample.status);
      const response = await send('/api').expect(sample.status);
      expect(response.body).toEqual(control.body);
      if (event) {
        await expect(
          db.event.findUnique({ where: { id: event.id } }),
        ).resolves.toEqual(event);
      }
    },
  );

  it.each([
    ['post', '/events'],
    ['put', '/events/:id'],
    ['delete', '/events/:id'],
    ['post', '/events/:id/add-seats'],
  ] as const)('denies a USER access to %s /api%s', async (method, template) => {
    const event = await createEvent();
    const path = template.replace(':id', event.id);
    const control = await api()
      [method]('/api/v1' + path)
      .auth(buyerToken, { type: 'bearer' })
      .expect(403);
    const response = await api()
      [method]('/api' + path)
      .auth(buyerToken, { type: 'bearer' })
      .expect(403);
    expect(response.body).toEqual(control.body);
    await expect(
      db.event.findUnique({ where: { id: event.id } }),
    ).resolves.toEqual(event);
  });

  describe('Step 2.3 protected event reads', () => {
    const paths = ['/api/events', '/api/v1/events'] as const;
    const category = `${tag}-protected-reads`;
    let firstId: string;
    let secondId: string;

    beforeAll(async () => {
      const later = await db.event.create({
        data: {
          ...eventPayload(),
          description: '',
          category,
          eventDate: new Date(Date.now() + 172_800_000),
        },
      });
      const earlier = await db.event.create({
        data: { ...eventPayload(), description: '', category },
      });
      firstId = earlier.id;
      secondId = later.id;
    });

    it.each([
      '/api/events',
      '/api/events/search',
      '/api/v1/events',
      '/api/v1/events/search',
    ])(
      'rejects anonymous GET %s using the JWT guard response',
      async (path) => {
        const response = await api().get(path).expect(401);
        expect(response.body).toEqual({
          statusCode: 401,
          message: 'Unauthorized',
        });
      },
    );

    describe.each(paths)('%s authenticated reads', (path) => {
      it.each([Role.USER, Role.ADMIN])(
        'lists upcoming events for %s with the existing page shape',
        async (role) => {
          const token = role === Role.ADMIN ? adminToken : buyerToken;
          const query = { page: 1, limit: 1 };
          const response = await api()
            .get(path)
            .auth(token, { type: 'bearer' })
            .query(query)
            .expect(200);
          const control = await api()
            .get('/api/v1/events')
            .auth(buyerToken, { type: 'bearer' })
            .query(query)
            .expect(200);

          expect(response.body).toEqual(control.body);
          expect(response.body).toMatchObject({
            meta: {
              page: 1,
              limit: 1,
              total: expect.any(Number),
              totalPages: expect.any(Number),
            },
            data: [
              expect.objectContaining({
                id: expect.any(String),
                eventDate: expect.any(String),
              }),
            ],
          });
        },
      );

      it.each([Role.USER, Role.ADMIN])(
        'filters and sorts events for %s across pages',
        async (role) => {
          const token = role === Role.ADMIN ? adminToken : buyerToken;
          const first = await api()
            .get(`${path}/search`)
            .auth(token, { type: 'bearer' })
            .query({ category, page: 1, limit: 1 })
            .expect(200);
          const second = await api()
            .get(`${path}/search`)
            .auth(token, { type: 'bearer' })
            .query({ category, page: 2, limit: 1 })
            .expect(200);

          expect(first.body).toEqual({
            data: [expect.objectContaining({ id: firstId, category })],
            meta: { page: 1, limit: 1, total: 2, totalPages: 2 },
          });
          expect(second.body).toEqual({
            data: [expect.objectContaining({ id: secondId, category })],
            meta: { page: 2, limit: 1, total: 2, totalPages: 2 },
          });
        },
      );
    });
  });
});
