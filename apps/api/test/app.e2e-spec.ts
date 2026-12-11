import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { type Event, Prisma, Role } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createHmac, randomUUID } from 'node:crypto';
import { getRounds } from 'bcrypt';
import { verifyPassword } from '../src/users/password';

jest.mock('@nestjs/observe', () => ({
  createObserveModule: () => ({
    ObserveModule: { forRoot: () => ({ module: class TestObserveModule {} }) },
  }),
}));

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  const testJwtSecret = 'e2e-only-signing-secret-never-used-by-the-api-runtime';
  const testJwtExpiry = 120;

  beforeAll(async () => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      JWT_SECRET: testJwtSecret,
      JWT_EXPIRES_IN_SECONDS: String(testJwtExpiry),
    });
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    const reader = await request(app.getHttpServer())
      .post('/api/v1/users/register')
      .send({
        name: 'Event reader',
        email: eventReaderEmail,
        password: 'event-reader-e2e-password',
      })
      .expect(201);
    eventReaderId = (reader.body as { id: string }).id;
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('uses the PostgreSQL 17 test database on port 5433', async () => {
    const prisma = app.get(PrismaService);

    await expect(prisma.$queryRaw`
      SELECT current_database() AS database,
             inet_server_port() AS port,
             current_setting('server_version_num')::int / 10000 AS major
    `).resolves.toEqual([
      { database: 'event_ticket_booking_test', port: 5433, major: 17 },
    ]);
  });

  const eventReaderEmail = `event-reader-${randomUUID()}@example.invalid`;
  let eventReaderId: string;

  function authenticatedEventRead(path: string) {
    // Sign at request time so the event-start test can advance the clock.
    const token = app.get(JwtService).sign({ sub: eventReaderId });
    return request(app.getHttpServer())
      .get(path)
      .auth(token, { type: 'bearer' });
  }

  describe('GET /api/v1/events', () => {
    const path = '/api/v1/events';
    const prefix = `upcoming-e2e-${randomUUID()}`;
    const pastCode = `${prefix}-past`;
    const upcomingCodes = [`${prefix}-a`, `${prefix}-b`, `${prefix}-c`];

    beforeAll(async () => {
      const now = Date.now();
      await app.get(PrismaService).event.createMany({
        data: [pastCode, ...upcomingCodes].map((eventCode, index) => ({
          eventCode,
          name: 'Listing test event',
          description: '',
          venue: 'Civic Hall',
          category: 'Music',
          eventDate: new Date(now + [-60_000, 60_000, 60_000, 120_000][index]),
          ticketPrice: 15,
          totalSeats: 50,
        })),
      });
    });

    afterAll(async () => {
      await app.get(PrismaService).event.deleteMany({
        where: { eventCode: { startsWith: prefix } },
      });
    });

    it('returns upcoming events for an authenticated user using the default pagination', async () => {
      const response = await authenticatedEventRead(path).expect(200);
      const total = await app.get(PrismaService).event.count({
        where: { eventDate: { gt: new Date() } },
      });
      expect(response.body.meta).toEqual({
        total,
        page: 1,
        limit: 20,
        totalPages: Math.ceil(total / 20),
      });
      const events = response.body.data as {
        eventCode: string;
        eventDate: string;
      }[];
      const returnedCodes = events.map(({ eventCode }) => eventCode);
      expect(returnedCodes).toEqual(expect.arrayContaining(upcomingCodes));
      expect(returnedCodes).not.toContain(pastCode);
      expect(
        events.every(({ eventDate }) => Date.parse(eventDate) > Date.now()),
      ).toBe(true);
    });

    it('paginates chronologically with stable ordering for equal dates', async () => {
      const expected = await app.get(PrismaService).event.findMany({
        where: { eventDate: { gt: new Date() } },
        orderBy: [{ eventDate: 'asc' }, { id: 'asc' }],
        take: 2,
        select: { id: true },
      });
      const [first, second] = await Promise.all(
        [1, 2].map((page) =>
          authenticatedEventRead(path).query({ page, limit: 1 }).expect(200),
        ),
      );
      expect(first.body.data).toEqual([expect.objectContaining(expected[0])]);
      expect(second.body.data).toEqual([expect.objectContaining(expected[1])]);
      expect(second.body.meta).toMatchObject({ page: 2, limit: 1 });
    });

    it('returns an empty page past the end of the result set', async () => {
      const total = await app.get(PrismaService).event.count({
        where: { eventDate: { gt: new Date() } },
      });
      const page = total + 1;
      const response = await authenticatedEventRead(path)
        .query({ page, limit: 1 })
        .expect(200);
      expect(response.body).toEqual({
        data: [],
        meta: { total, page, limit: 1, totalPages: total },
      });
    });

    it('returns zero upcoming events once the last event has started', async () => {
      const latest = await app.get(PrismaService).event.findFirstOrThrow({
        orderBy: { eventDate: 'desc' },
        select: { eventDate: true },
      });
      const clock = jest
        .spyOn(Date, 'now')
        .mockReturnValue(latest.eventDate.getTime());
      try {
        const response = await authenticatedEventRead(path).expect(200);
        expect(response.body).toEqual({
          data: [],
          meta: { total: 0, page: 1, limit: 20, totalPages: 0 },
        });
      } finally {
        clock.mockRestore();
      }
    });

    it.each([
      'page=0',
      'page=-1',
      'page=1.5',
      'page=',
      'page=1e2',
      'page=1&page=2',
      'limit=0',
      'limit=101',
      'limit=abc',
      'page=2147483648&limit=100',
      'category=Music',
    ])('rejects invalid query %s', async (query) => {
      await authenticatedEventRead(`${path}?${query}`).expect(400);
    });
  });

  describe('GET /api/v1/events/search', () => {
    const path = '/api/v1/events/search';
    const prefix = `search-e2e-${randomUUID()}`;
    const category = `${prefix}-music`;
    const venue = `${prefix} Hall`;
    const dates = [
      '2000-01-01T12:00:00Z',
      '2090-05-01T12:00:00Z',
      '2090-05-02T23:59:59.999Z',
      '2090-05-03T00:00:00Z',
    ];
    let fixtures: Event[];

    beforeAll(async () => {
      fixtures = await app.get(PrismaService).event.createManyAndReturn({
        data: dates.map((date, index) => ({
          eventCode: `${prefix}-${index}`,
          name: `${prefix} ${['Jazz Past', 'Jazz 100%', 'Jazz 100X Finale', 'Rock'][index]}`,
          venue: index === 3 ? `${prefix} Arena` : venue,
          category: index === 3 ? `${prefix}-rock` : category,
          eventDate: new Date(date),
          ticketPrice: ['5.00', '10.10', '20.20', '30.30'][index],
          description: '',
          totalSeats: 20,
        })),
      });
    });

    afterAll(async () => {
      await app
        .get(PrismaService)
        .event.deleteMany({ where: { eventCode: { startsWith: prefix } } });
    });

    it.each([
      ['name', () => ({ name: `${prefix.toUpperCase()} jAzZ` }), [0, 1, 2]],
      ['literal wildcard', () => ({ name: `${prefix} Jazz 100%` }), [1]],
      ['venue', () => ({ venue: `${prefix.toUpperCase()} hAl` }), [0, 1, 2]],
      ['category', () => ({ category }), [0, 1, 2]],
      ['start date', () => ({ name: prefix, startDate: '2090-05-02' }), [2, 3]],
      ['end date', () => ({ name: prefix, endDate: '2090-05-02' }), [0, 1, 2]],
      ['minimum price', () => ({ name: prefix, minPrice: '20.20' }), [2, 3]],
      ['maximum price', () => ({ name: prefix, maxPrice: '10.10' }), [0, 1]],
      [
        'combined filters',
        () => ({
          name: `${prefix} jazz`,
          venue,
          category,
          startDate: '2090-05-01T17:30:00+05:30',
          endDate: '2090-05-02',
          minPrice: '10.10',
          maxPrice: '20.20',
        }),
        [1, 2],
      ],
      ['no matches', () => ({ name: `${prefix} missing` }), []],
    ] as const)(
      'filters by %s for an authenticated user',
      async (_label, query, expected) => {
        const response = await authenticatedEventRead(path)
          .query(query())
          .expect(200);
        const { data, meta } = response.body as {
          data: Event[];
          meta: unknown;
        };
        expect(data.map(({ eventCode }) => eventCode)).toEqual(
          expected.map((index) => `${prefix}-${index}`),
        );
        expect(meta).toEqual({
          total: expected.length,
          page: 1,
          limit: 20,
          totalPages: expected.length ? 1 : 0,
        });
      },
    );

    it('returns the upcoming listing when no filters are supplied', async () => {
      const result = await authenticatedEventRead(path).expect(200);
      const listing =
        await authenticatedEventRead('/api/v1/events').expect(200);
      expect(result.body).toEqual(listing.body);
    });

    it('orders results deterministically and paginates up to the maximum limit', async () => {
      const prisma = app.get(PrismaService);
      const tied = fixtures.filter(
        (event) =>
          event.eventCode === `${prefix}-1` ||
          event.eventCode === `${prefix}-2`,
      );
      await prisma.event.updateMany({
        where: { id: { in: tied.map(({ id }) => id) } },
        data: { eventDate: new Date(dates[1]) },
      });
      const expectedIds = tied.map(({ id }) => id).sort();
      const first = await authenticatedEventRead(path)
        .query({ category, page: 2, limit: 1 })
        .expect(200);
      expect(first.body).toMatchObject({
        data: [{ id: expectedIds[0] }],
        meta: { total: 3, page: 2, limit: 1, totalPages: 3 },
      });
      const second = await authenticatedEventRead(path)
        .query({ category, page: 3, limit: 1 })
        .expect(200);
      expect(second.body).toMatchObject({ data: [{ id: expectedIds[1] }] });
      const maximum = await authenticatedEventRead(path)
        .query({ category, limit: 100 })
        .expect(200);
      expect(maximum.body).toMatchObject({ meta: { limit: 100, total: 3 } });
    });

    it.each([
      'startDate=2090-02-30',
      'endDate=not-a-date',
      'startDate=2090-05-03&endDate=2090-05-02',
      'minPrice=NaN',
      'maxPrice=-1',
      'maxPrice=10usd',
      'minPrice=10.11&maxPrice=10.10',
      'page=0',
      'limit=101',
      'category=',
      'name=one&name=two',
      'minPrice=1&minPrice=2',
      'unrecognized=value',
      'category=Music%00Jazz',
    ])('rejects malformed or invalid query %s', async (query) => {
      const response = await authenticatedEventRead(`${path}?${query}`).expect(
        400,
      );
      expect(response.body.message).not.toBe(
        'Validation failed (uuid is expected)',
      );
    });
  });

  describe('GET /api/v1/events/:id', () => {
    const path = '/api/v1/events';
    const prefix = `event-details-e2e-${randomUUID()}`;
    const dates = {
      past: new Date('2000-01-01T00:00:00.000Z'),
      upcoming: new Date(Date.now() + 86_400_000),
    };
    let events: Event[];

    beforeAll(async () => {
      events = await app.get(PrismaService).event.createManyAndReturn({
        data: Object.entries(dates).map(([label, eventDate]) => ({
          eventCode: `${prefix}-${label}`,
          name: 'Detail test concert',
          description: 'An outdoor concert',
          venue: 'Civic Hall',
          category: 'Music',
          eventDate,
          ticketPrice: '35.75',
          totalSeats: 120,
        })),
      });
    });

    afterAll(async () => {
      await app
        .get(PrismaService)
        .event.deleteMany({ where: { eventCode: { startsWith: prefix } } });
    });

    it.each(['upcoming', 'past'])(
      'returns complete details for a %s event without a token',
      async (label) => {
        const event = events.find(
          ({ eventCode }) => eventCode === `${prefix}-${label}`,
        );
        if (!event) throw new Error('Missing event fixture');

        const response = await request(app.getHttpServer())
          .get(`${path}/${event.id}`)
          .expect(200);

        expect(response.body).toEqual({
          ...event,
          eventDate: event.eventDate.toISOString(),
          ticketPrice: event.ticketPrice.toString(),
          createdAt: event.createdAt.toISOString(),
          updatedAt: event.updatedAt.toISOString(),
        });
      },
    );

    it('returns 404 for a valid UUID with no matching event', async () => {
      const response = await request(app.getHttpServer())
        .get(`${path}/${randomUUID()}`)
        .expect(404);
      expect(response.body).toMatchObject({
        statusCode: 404,
        message: 'Event not found',
      });
    });

    it('returns 400 for a malformed UUID', async () => {
      await request(app.getHttpServer()).get(`${path}/not-a-uuid`).expect(400);
    });
  });

  describe('POST /api/v1/events/:id/book', () => {
    const prefix = `booking-request-e2e-${randomUUID()}`;
    const email = `${prefix}@example.invalid`;
    const password = 'booking-request-test-password';
    const path = (eventId: string) => `/api/v1/events/${eventId}/book`;
    const unknownId = randomUUID();
    let token: string;
    let upcoming: Event;
    let past: Event;

    beforeAll(async () => {
      await request(app.getHttpServer())
        .post('/api/v1/users/register')
        .send({ name: 'Booking test user', email, password })
        .expect(201);
      const login = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200);
      expect(login.body.role).toBe(Role.USER);
      token = (login.body as { accessToken: string }).accessToken;
      const prisma = app.get(PrismaService);
      const event = {
        name: 'Booking test event',
        description: '',
        venue: 'Civic Hall',
        category: 'Music',
        ticketPrice: '20.00',
        totalSeats: 3,
      };
      upcoming = await prisma.event.create({
        data: {
          ...event,
          eventCode: `${prefix}-future`,
          eventDate: new Date(Date.now() + 86_400_000),
        },
      });
      past = await prisma.event.create({
        data: {
          ...event,
          eventCode: `${prefix}-past`,
          eventDate: new Date('2000-01-01T00:00:00Z'),
        },
      });
    });

    afterEach(async () => {
      const prisma = app.get(PrismaService);
      const ids = [upcoming.id, past.id];
      await expect(
        prisma.booking.count({ where: { eventId: { in: ids } } }),
      ).resolves.toBe(0);
      const events = await prisma.event.findMany({
        where: { id: { in: ids } },
        select: { id: true, availableSeats: true },
      });
      expect(events).toHaveLength(2);
      expect(events).toEqual(
        expect.arrayContaining(
          [upcoming, past].map(({ id, availableSeats }) => ({
            id,
            availableSeats,
          })),
        ),
      );
    });

    afterAll(async () => {
      const prisma = app.get(PrismaService);
      await prisma.booking.deleteMany({
        where: { event: { eventCode: { startsWith: prefix } } },
      });
      await prisma.event.deleteMany({
        where: { eventCode: { startsWith: prefix } },
      });
      await prisma.user.deleteMany({ where: { email } });
    });

    const authenticated = (eventId: string) =>
      request(app.getHttpServer())
        .post(path(eventId))
        .set('Authorization', `Bearer ${token}`);

    it('allows an authenticated USER to book an eligible event', async () => {
      const prisma = app.get(PrismaService);
      const eligible = await prisma.event.create({
        data: {
          eventCode: `${prefix}-eligible`,
          name: upcoming.name,
          description: upcoming.description,
          venue: upcoming.venue,
          category: upcoming.category,
          eventDate: upcoming.eventDate,
          ticketPrice: upcoming.ticketPrice,
          totalSeats: upcoming.totalSeats,
        },
      });
      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      const response = await authenticated(eligible.id)
        .send({ tickets: 2 })
        .expect(201);
      expect(response.body).toMatchObject({
        userId: user.id,
        eventId: eligible.id,
        quantity: 2,
        status: 'CONFIRMED',
        bookingCode: expect.any(String),
      });
    });

    it.each([
      ['missing tickets', {}],
      ['zero tickets', { tickets: 0 }],
      ['negative tickets', { tickets: -1 }],
      ['decimal tickets', { tickets: 1.5 }],
      ['string tickets', { tickets: '2' }],
      ['null tickets', { tickets: null }],
      ['an array body', [{ tickets: 2 }]],
      ['unknown fields', { tickets: 2, extra: true }],
      ['client-supplied user ID', { tickets: 2, userId: randomUUID() }],
    ])('returns 400 for %s without writing', async (_label, body) => {
      await authenticated(upcoming.id).send(body).expect(400);
    });

    describe('Step 6 request validation', () => {
      it.each([
        ['an array quantity', { tickets: [2] }],
        ['an object quantity', { tickets: { count: 2 } }],
        [
          'a quantity above the PostgreSQL integer limit',
          { tickets: 2_147_483_648 },
        ],
      ])('returns 400 for %s without writing', async (_label, body) => {
        await authenticated(upcoming.id).send(body).expect(400);
      });

      it('rejects malformed JSON without writing', async () => {
        await authenticated(upcoming.id)
          .set('Content-Type', 'application/json')
          .send('{"tickets":')
          .expect(400);
      });
    });

    it('returns 401 for missing authentication', async () => {
      await request(app.getHttpServer())
        .post(path(upcoming.id))
        .send({ tickets: 1 })
        .expect(401);
    });

    it('returns 401 for an invalid JWT', async () => {
      await request(app.getHttpServer())
        .post(path(upcoming.id))
        .set('Authorization', 'Bearer not-a-jwt')
        .send({ tickets: 1 })
        .expect(401);
    });

    it('returns 400 for an invalid event UUID', async () => {
      await authenticated('not-a-uuid').send({ tickets: 1 }).expect(400);
    });

    it('returns 404 for an unknown event', async () => {
      const response = await authenticated(unknownId)
        .send({ tickets: 1 })
        .expect(404);
      expect(response.body).toMatchObject({ message: 'Event not found' });
    });

    it('returns 409 for an event that has already started', async () => {
      const response = await authenticated(past.id)
        .send({ tickets: 1 })
        .expect(409);
      expect(response.body).toMatchObject({
        message: 'Event has already started',
      });
    });

    it('returns 409 for insufficient seats', async () => {
      const response = await authenticated(upcoming.id)
        .send({ tickets: 4 })
        .expect(409);
      expect(response.body).toMatchObject({
        message: 'Insufficient available seats',
      });
    });
  });

  describe('POST /api/v1/users/register', () => {
    const path = '/api/v1/users/register';
    const user = {
      name: 'Ada Lovelace',
      email: `registration-${randomUUID()}@example.invalid`,
      password: 'valid-password',
    };

    afterEach(async () => {
      await app
        .get(PrismaService)
        .user.deleteMany({ where: { email: user.email } });
    });

    it('rejects a client-provided role and invalid registration data', async () => {
      for (const payload of [
        { ...user, role: 'ADMIN' },
        { ...user, email: 'invalid' },
        { ...user, name: ' ' },
        { ...user, password: 'short' },
      ]) {
        await request(app.getHttpServer()).post(path).send(payload).expect(400);
      }
    });

    it('handles concurrent duplicates and returns only the safe fields', async () => {
      const [first, second] = await Promise.all([
        request(app.getHttpServer()).post(path).send(user),
        request(app.getHttpServer()).post(path).send(user),
      ]);
      expect([first.status, second.status].sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
      const created = first.status === 201 ? first : second;
      const rejected = first.status === 409 ? first : second;
      const prisma = app.get(PrismaService);
      const stored = await prisma.user.findUniqueOrThrow({
        where: { email: user.email },
      });

      expect(created.body).toEqual({
        id: stored.id,
        name: user.name,
        email: user.email,
        role: 'USER',
        createdAt: stored.createdAt.toISOString(),
      });
      expect(stored.password).not.toBe(user.password);
      expect(getRounds(stored.password)).toBe(12);
      await expect(
        verifyPassword(user.password, stored.password),
      ).resolves.toBe(true);
      await expect(
        verifyPassword('wrong-password', stored.password),
      ).resolves.toBe(false);
      expect(created.text).not.toContain(user.password);
      expect(created.text).not.toContain(stored.password);
      expect(rejected.text).not.toContain(stored.password);
      expect(rejected.text).not.toContain(user.password);
    });

    it('rejects a password over 72 UTF-8 bytes without storing or echoing it', async () => {
      const password = 'é'.repeat(37);
      const response = await request(app.getHttpServer())
        .post(path)
        .send({ ...user, password })
        .expect(400);

      expect(response.text).not.toContain(password);
      await expect(
        app
          .get(PrismaService)
          .user.findUnique({ where: { email: user.email } }),
      ).resolves.toBeNull();
    });
  });

  describe('POST /api/v1/auth/login', () => {
    const path = '/api/v1/auth/login';
    const credentials = {
      email: `login-${randomUUID()}@example.invalid`,
      password: '  login-test-password  ',
    };

    beforeAll(async () => {
      await request(app.getHttpServer())
        .post('/api/v1/users/register')
        .send({ name: 'Ada Lovelace', ...credentials })
        .expect(201);
    });

    afterAll(async () => {
      await app
        .get(PrismaService)
        .user.deleteMany({ where: { email: credentials.email } });
    });

    it('returns safe user details and a signed access token with only the expected claims', async () => {
      const stored = await app.get(PrismaService).user.findUniqueOrThrow({
        where: { email: credentials.email },
      });
      const response = await request(app.getHttpServer())
        .post(path)
        .send(credentials)
        .expect(200);

      expect(response.body).toEqual({
        id: stored.id,
        name: stored.name,
        email: stored.email,
        role: stored.role,
        createdAt: stored.createdAt.toISOString(),
        accessToken: expect.any(String),
      });
      const token = (response.body as { accessToken: string }).accessToken;
      const [header, payload, signature] = token.split('.');
      expect(
        JSON.parse(Buffer.from(header, 'base64url').toString('utf8')),
      ).toEqual({
        alg: 'HS256',
        typ: 'JWT',
      });
      expect(signature).toBe(
        createHmac('sha256', testJwtSecret)
          .update(`${header}.${payload}`)
          .digest('base64url'),
      );
      const claims = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as {
        sub: string;
        iat: number;
        exp: number;
      };
      expect(claims).toEqual({
        sub: stored.id,
        iat: expect.any(Number),
        exp: claims.iat + testJwtExpiry,
      });
      expect(claims.exp).toBeGreaterThan(Date.now() / 1000);
      expect(response.text).not.toContain(stored.password);
      expect(response.text).not.toContain(credentials.password);
    });

    it('returns identical generic 401 responses for unknown emails and wrong passwords', async () => {
      const unknown = await request(app.getHttpServer())
        .post(path)
        .send({
          ...credentials,
          email: `unknown-${randomUUID()}@example.invalid`,
        })
        .expect(401);
      const wrongPassword = await request(app.getHttpServer())
        .post(path)
        .send({ ...credentials, password: 'wrong-password' })
        .expect(401);

      expect(unknown.body).toEqual(wrongPassword.body);
      expect(unknown.body).toEqual({
        statusCode: 401,
        message: 'Invalid email or password',
        error: 'Unauthorized',
      });
    });

    describe('GET /api/v1/auth/me', () => {
      const profilePath = '/api/v1/auth/me';
      let loginResponse: { id: string; accessToken: string };

      beforeAll(async () => {
        const response = await request(app.getHttpServer())
          .post(path)
          .send(credentials)
          .expect(200);
        loginResponse = response.body as typeof loginResponse;
      });

      it('returns the current user’s public profile for a valid login token', async () => {
        const stored = await app.get(PrismaService).user.findUniqueOrThrow({
          where: { email: credentials.email },
        });
        const response = await request(app.getHttpServer())
          .get(profilePath)
          .set('Authorization', `bEaReR ${loginResponse.accessToken}`)
          .expect(200);

        expect(response.body).toEqual({
          id: stored.id,
          name: stored.name,
          email: stored.email,
          role: stored.role,
          createdAt: stored.createdAt.toISOString(),
        });
      });

      it.each([
        'missing authorization',
        'wrong authorization scheme',
        'malformed token',
        'wrong signing secret',
        'wrong signing algorithm',
        'expired token',
        'missing expiry',
        'invalid user ID',
        'nonexistent user',
      ])('returns a generic 401 for %s', async (scenario) => {
        const jwt = new JwtService({ secret: testJwtSecret });
        const claims = { sub: loginResponse.id };
        const authorization: Record<string, () => string | undefined> = {
          'missing authorization': () => undefined,
          'wrong authorization scheme': () =>
            `Basic ${loginResponse.accessToken}`,
          'malformed token': () => 'Bearer not-a-jwt',
          'wrong signing secret': () =>
            `Bearer ${jwt.sign(claims, { secret: 'different-signing-secret', expiresIn: 60 })}`,
          'wrong signing algorithm': () =>
            `Bearer ${jwt.sign(claims, { algorithm: 'HS384', expiresIn: 60 })}`,
          'expired token': () =>
            `Bearer ${jwt.sign(claims, { expiresIn: -60 })}`,
          'missing expiry': () => `Bearer ${jwt.sign(claims)}`,
          'invalid user ID': () =>
            `Bearer ${jwt.sign({ sub: 'not-a-uuid' }, { expiresIn: 60 })}`,
          'nonexistent user': () =>
            `Bearer ${jwt.sign({ sub: randomUUID() }, { expiresIn: 60 })}`,
        };
        const header = authorization[scenario]();
        const call = request(app.getHttpServer()).get(profilePath);
        if (header) call.set('Authorization', header);

        const response = await call.expect(401);
        expect(response.body).toEqual({
          statusCode: 401,
          message: 'Unauthorized',
        });
      });
    });

    it.each([
      ['invalid email', { ...credentials, email: 'invalid' }],
      ['missing email', { password: credentials.password }],
      ['missing password', { email: credentials.email }],
    ])('returns 400 for %s', async (_description, body) => {
      const response = await request(app.getHttpServer())
        .post(path)
        .send(body)
        .expect(400);
      expect(response.text).not.toContain(credentials.password);
    });
  });

  describe('role-based authorization', () => {
    const userEmail = `rbac-user-${randomUUID()}@example.invalid`;
    const adminEmail = `rbac-admin-${randomUUID()}@example.invalid`;
    const password = 'rbac-test-password';
    const adminPath = '/api/v1/admin/me';
    const tokens: Record<Role, string> = { USER: '', ADMIN: '' };

    beforeAll(async () => {
      for (const [role, email] of [
        [Role.USER, userEmail],
        [Role.ADMIN, adminEmail],
      ] as const) {
        await request(app.getHttpServer())
          .post('/api/v1/users/register')
          .send({ name: 'RBAC test user', email, password })
          .expect(201);
        if (role === Role.ADMIN) {
          await app.get(PrismaService).user.update({
            where: { email },
            data: { role: Role.ADMIN },
          });
        }
        const response = await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email, password })
          .expect(200);
        tokens[role] = (response.body as { accessToken: string }).accessToken;
      }
    });

    afterAll(async () => {
      await app.get(PrismaService).user.deleteMany({
        where: { email: { in: [userEmail, adminEmail] } },
      });
    });

    it.each([Role.USER, Role.ADMIN])(
      'allows %s to use the normal user endpoint',
      async (role) => {
        const response = await request(app.getHttpServer())
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${tokens[role]}`)
          .expect(200);
        expect(response.body).toMatchObject({ role });
      },
    );

    it('allows ADMIN to use the admin endpoint', async () => {
      const response = await request(app.getHttpServer())
        .get(adminPath)
        .set('Authorization', `Bearer ${tokens.ADMIN}`)
        .expect(200);
      expect(response.body).toMatchObject({
        email: adminEmail,
        role: Role.ADMIN,
      });
    });

    it('returns 403 for an authenticated USER on the admin endpoint', async () => {
      await request(app.getHttpServer())
        .get(adminPath)
        .set('Authorization', `Bearer ${tokens.USER}`)
        .expect(403);
    });

    it('returns 401 for missing and invalid credentials on the admin endpoint', async () => {
      await request(app.getHttpServer()).get(adminPath).expect(401);
      await request(app.getHttpServer())
        .get(adminPath)
        .set('Authorization', 'Bearer not-a-jwt')
        .expect(401);
    });

    it('uses the current database role even when the token predates a role change', async () => {
      const prisma = app.get(PrismaService);
      await prisma.user.update({
        where: { email: adminEmail },
        data: { role: Role.USER },
      });
      try {
        await request(app.getHttpServer())
          .get(adminPath)
          .set('Authorization', `Bearer ${tokens.ADMIN}`)
          .expect(403);
      } finally {
        await prisma.user.update({
          where: { email: adminEmail },
          data: { role: Role.ADMIN },
        });
      }
    });
    describe('DELETE /api/v1/events/:id', () => {
      const eventCode = `delete-event-e2e-${randomUUID()}`;
      const bookingTable = Prisma.raw(
        `"EventBookingTest_${randomUUID().replaceAll('-', '')}"`,
      );
      const prisma = () => app.get(PrismaService);
      let event: Event;
      let bookingTableCreated = false;

      beforeAll(async () => {
        const [database] = await prisma().$queryRaw<{ name: string }[]>`
          SELECT current_database() AS name
        `;
        expect(database.name).toBe('event_ticket_booking_test');
        await prisma().$executeRaw`
          CREATE TABLE ${bookingTable} (
            "eventId" UUID NOT NULL REFERENCES "Event"("id") ON DELETE RESTRICT
          )
        `;
        bookingTableCreated = true;
      });

      beforeEach(async () => {
        event = await prisma().event.create({
          data: {
            eventCode,
            name: 'Delete test event',
            description: '',
            venue: 'Civic Hall',
            category: 'Music',
            eventDate: new Date(Date.now() + 86_400_000),
            ticketPrice: '25.00',
            totalSeats: 50,
          },
        });
      });

      afterEach(async () => {
        if (bookingTableCreated && event) {
          await prisma()
            .$executeRaw`DELETE FROM ${bookingTable} WHERE "eventId" = ${event.id}::uuid`;
          await prisma().event.deleteMany({ where: { id: event.id } });
        }
      });

      afterAll(async () => {
        if (bookingTableCreated)
          await prisma().$executeRaw`DROP TABLE ${bookingTable}`;
      });

      const path = (id: string) => `/api/v1/events/${id}`;
      const remove = (id: string, role: Role = Role.ADMIN) =>
        request(app.getHttpServer())
          .delete(path(id))
          .set('Authorization', `Bearer ${tokens[role]}`);

      const insertBooking = (id: string) => prisma().$executeRaw`
        INSERT INTO ${bookingTable} ("eventId") VALUES (${id}::uuid)
      `;

      it('returns an empty 204, removes the database row, then returns 404 on repeat', async () => {
        const response = await remove(event.id).expect(204);
        expect(response.text).toBe('');
        await expect(
          prisma().event.findUnique({ where: { id: event.id } }),
        ).resolves.toBeNull();
        await remove(event.id).expect(404);
      });

      it('returns 403 for a USER', async () => {
        await remove(event.id, Role.USER).expect(403);
      });

      it('returns 401 for a missing, malformed, or invalid token', async () => {
        await request(app.getHttpServer()).delete(path(event.id)).expect(401);
        await request(app.getHttpServer())
          .delete(path(event.id))
          .set('Authorization', 'Bearer')
          .expect(401);
        await request(app.getHttpServer())
          .delete(path(event.id))
          .set('Authorization', 'Bearer not-a-jwt')
          .expect(401);
        const wrongSigner = new JwtService({
          secret: 'different-signing-secret',
        });
        const invalidToken = wrongSigner.sign(
          { sub: randomUUID() },
          { expiresIn: 60 },
        );
        await request(app.getHttpServer())
          .delete(path(event.id))
          .set('Authorization', `Bearer ${invalidToken}`)
          .expect(401);
      });

      it('returns 400 for an invalid UUID', async () => {
        await remove('not-a-uuid').expect(400);
      });

      it('returns 404 for a valid UUID without an event', async () => {
        const response = await remove(randomUUID()).expect(404);
        expect(response.body).toMatchObject({ message: 'Event not found' });
      });

      it('returns 409 and preserves both rows if a booking references the event', async () => {
        await insertBooking(event.id);
        await remove(event.id).expect(409);
        await expect(
          prisma().event.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({ id: event.id });
        await expect(
          prisma()
            .$queryRaw`SELECT "eventId" FROM ${bookingTable} WHERE "eventId" = ${event.id}::uuid`,
        ).resolves.toEqual([{ eventId: event.id }]);
      });

      it('allows only one of two simultaneous deletes to succeed', async () => {
        const responses = await Promise.all([
          remove(event.id),
          remove(event.id),
        ]);
        expect(
          responses.map(({ status }) => status).sort((a, b) => a - b),
        ).toEqual([204, 404]);
      });

      it('keeps referential integrity when booking insertion races deletion', async () => {
        const [deleted, booked] = await Promise.allSettled([
          remove(event.id),
          insertBooking(event.id),
        ]);
        expect(deleted.status).toBe('fulfilled');
        if (deleted.status !== 'fulfilled') throw deleted.reason;
        if (booked.status === 'fulfilled') {
          expect(deleted.value.status).toBe(409);
          await expect(
            prisma().event.findUnique({ where: { id: event.id } }),
          ).resolves.toMatchObject({ id: event.id });
        } else {
          expect(deleted.value.status).toBe(204);
          expect(booked.reason).toMatchObject({
            code: 'P2010',
            meta: { code: '23503' },
          });
        }
      });
    });

    describe('PUT /api/v1/events/:id', () => {
      const path = '/api/v1/events';
      const prefix = `put-event-e2e-${randomUUID()}`;
      const duplicateCode = `${prefix}-existing`;
      const replacement = {
        eventCode: `${prefix}-replacement`,
        name: 'Updated concert',
        venue: 'New venue',
        category: 'Music',
        eventDate: '2090-05-01T12:00:00Z',
        ticketPrice: 12.5,
        totalSeats: 20,
      };
      let event: Event;
      const prisma = () => app.get(PrismaService);

      beforeEach(async () => {
        const data = {
          name: 'Original event',
          description: 'Original description',
          venue: 'Original hall',
          category: 'Conference',
          eventDate: new Date('2090-05-02T12:00:00Z'),
          ticketPrice: '10.00',
          totalSeats: 50,
        };
        event = await prisma().event.create({
          data: { ...data, eventCode: `${prefix}-target` },
        });
        await prisma().event.create({
          data: { ...data, eventCode: duplicateCode },
        });
      });

      afterEach(async () => {
        await prisma().event.deleteMany({
          where: { eventCode: { startsWith: prefix } },
        });
      });

      const put = (id: string, role: Role = Role.ADMIN) =>
        request(app.getHttpServer())
          .put(`${path}/${id}`)
          .set('Authorization', `Bearer ${tokens[role]}`);

      it('replaces the writable fields, clears an omitted description, and updates availability', async () => {
        const response = await put(event.id).send(replacement).expect(200);
        expect(response.body).toMatchObject({
          ...replacement,
          id: event.id,
          description: '',
          eventDate: new Date(replacement.eventDate).toISOString(),
          ticketPrice: '12.5',
          availableSeats: 20,
          createdAt: event.createdAt.toISOString(),
        });
        await expect(
          prisma().event.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          eventCode: replacement.eventCode,
          description: '',
          availableSeats: 20,
        });
      });

      it('returns 401 without authentication', async () => {
        await request(app.getHttpServer())
          .put(`${path}/${event.id}`)
          .send(replacement)
          .expect(401);
      });

      it('returns 403 for a USER', async () => {
        await put(event.id, Role.USER).send(replacement).expect(403);
      });

      it('rejects an invalid UUID', async () => {
        await put('not-a-uuid').send(replacement).expect(400);
      });

      it('returns 404 for a missing event', async () => {
        const response = await put(randomUUID()).send(replacement).expect(404);
        expect(response.body).toMatchObject({ message: 'Event not found' });
      });

      it('rejects an existing event code without changing the target', async () => {
        await put(event.id)
          .send({ ...replacement, eventCode: duplicateCode })
          .expect(409);
        await expect(
          prisma().event.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          eventCode: event.eventCode,
          totalSeats: event.totalSeats,
          availableSeats: event.availableSeats,
        });
      });

      it.each([
        ['a partial body', { name: 'Only name' }],
        ['an invalid price', { ...replacement, ticketPrice: -1 }],
        ['a protected field', { ...replacement, availableSeats: 5 }],
        [
          'an embedded null in the description',
          { ...replacement, description: 'Live\u0000music' },
        ],
      ])('rejects %s', async (_label, body) => {
        await put(event.id).send(body).expect(400);
      });

      it('preserves unavailable seats and rejects capacity below them', async () => {
        await prisma().event.update({
          where: { id: event.id },
          data: { availableSeats: 45 },
        });
        const response = await put(event.id)
          .send({ ...replacement, totalSeats: 10 })
          .expect(200);
        expect(response.body).toMatchObject({
          totalSeats: 10,
          availableSeats: 5,
        });
        await put(event.id)
          .send({ ...replacement, totalSeats: 4 })
          .expect(400);
        await expect(
          prisma().event.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({
          totalSeats: 10,
          availableSeats: 5,
        });
      });

      it('keeps seat inventory consistent when PUT and PATCH run concurrently', async () => {
        await prisma().event.update({
          where: { id: event.id },
          data: { availableSeats: 45 },
        });
        await Promise.all([
          put(event.id)
            .send({ ...replacement, totalSeats: 60 })
            .expect(200),
          request(app.getHttpServer())
            .patch(`${path}/${event.id}`)
            .set('Authorization', `Bearer ${tokens.ADMIN}`)
            .send({ totalSeats: 70 })
            .expect(200),
        ]);
        const updated = await prisma().event.findUniqueOrThrow({
          where: { id: event.id },
        });
        expect([60, 70]).toContain(updated.totalSeats);
        expect(updated.totalSeats - updated.availableSeats).toBe(5);
      });
    });

    describe('PATCH /api/v1/events/:id', () => {
      const prefix = `patch-event-e2e-${randomUUID()}`;
      const otherCode = `${prefix}-other`;
      const path = '/api/v1/events';
      let event: Event;
      const prisma = () => app.get(PrismaService);

      beforeEach(async () => {
        const data = {
          name: 'Patch test event',
          description: 'Original description',
          venue: 'Civic Hall',
          category: 'Music',
          eventDate: new Date(Date.now() + 86_400_000),
          ticketPrice: '125.50',
          totalSeats: 50,
          updatedAt: new Date('2000-01-01T00:00:00Z'),
        };
        event = await prisma().event.create({
          data: { ...data, eventCode: `${prefix}-target` },
        });
        await prisma().event.create({
          data: { ...data, eventCode: otherCode },
        });
      });

      afterEach(async () => {
        await prisma().event.deleteMany({
          where: { eventCode: { startsWith: prefix } },
        });
      });

      function patch(id: string, role: Role = Role.ADMIN) {
        return request(app.getHttpServer())
          .patch(`${path}/${id}`)
          .set('Authorization', `Bearer ${tokens[role]}`);
      }

      it('lets an ADMIN update selected fields and preserves the rest', async () => {
        const response = await patch(event.id)
          .send({ name: 'Updated event', description: '' })
          .expect(200);
        const stored = await prisma().event.findUniqueOrThrow({
          where: { id: event.id },
        });

        expect(response.body).toEqual({
          ...event,
          name: 'Updated event',
          description: '',
          ticketPrice: event.ticketPrice.toString(),
          eventDate: event.eventDate.toISOString(),
          createdAt: event.createdAt.toISOString(),
          updatedAt: stored.updatedAt.toISOString(),
        });
        expect(stored.updatedAt > event.updatedAt).toBe(true);
      });

      it('updates all supported fields and adjusts availability while preserving unavailable seats', async () => {
        await prisma().event.update({
          where: { id: event.id },
          data: { availableSeats: 45 },
        });
        const changes = {
          eventCode: `${prefix}-updated`,
          name: 'New name',
          description: 'New details',
          venue: 'New venue',
          category: 'Conference',
          eventDate: new Date(Date.now() + 172_800_000).toISOString(),
          ticketPrice: 0,
          totalSeats: 60,
        };
        const response = await patch(event.id).send(changes).expect(200);

        expect(response.body).toMatchObject({
          ...changes,
          ticketPrice: '0',
          availableSeats: 55,
        });
        const reduced = await patch(event.id)
          .send({ totalSeats: 5 })
          .expect(200);
        expect(reduced.body).toMatchObject({
          totalSeats: 5,
          availableSeats: 0,
        });
        await patch(event.id).send({ totalSeats: 4 }).expect(400);
        await expect(
          prisma().event.findUnique({ where: { id: event.id } }),
        ).resolves.toMatchObject({ totalSeats: 5, availableSeats: 0 });
      });

      it('keeps inventory consistent across simultaneous capacity updates', async () => {
        await prisma().event.update({
          where: { id: event.id },
          data: { availableSeats: 45 },
        });
        await Promise.all(
          [60, 70].map((totalSeats) =>
            patch(event.id).send({ totalSeats }).expect(200),
          ),
        );
        const stored = await prisma().event.findUniqueOrThrow({
          where: { id: event.id },
        });
        expect(stored.totalSeats - stored.availableSeats).toBe(5);
      });

      it('forbids a USER', async () => {
        await patch(event.id, Role.USER)
          .send({ name: 'Forbidden' })
          .expect(403);
      });

      it('rejects a missing or invalid token', async () => {
        await request(app.getHttpServer())
          .patch(`${path}/${event.id}`)
          .send({ name: 'Denied' })
          .expect(401);
        await request(app.getHttpServer())
          .patch(`${path}/${event.id}`)
          .set('Authorization', 'Bearer not-a-jwt')
          .send({ name: 'Denied' })
          .expect(401);
      });

      it('returns a not-found error for an unknown UUID', async () => {
        const response = await patch(randomUUID())
          .send({ name: 'Unknown' })
          .expect(404);
        expect(response.body).toMatchObject({ message: 'Event not found' });
      });

      it('returns 409 for a duplicate event code', async () => {
        await patch(event.id).send({ eventCode: otherCode }).expect(409);
      });

      it('rejects an invalid UUID or a missing request body', async () => {
        await patch('not-a-uuid').send({ name: 'Invalid UUID' }).expect(400);
        await patch(event.id).expect(400);
      });

      it.each([
        ['empty body', {}],
        ['blank name', { name: ' ' }],
        ['null text', { venue: null }],
        ['an embedded null in the venue', { venue: 'Hall\u0000A' }],
        ['null description', { description: null }],
        ['past date', { eventDate: '2000-01-01T00:00:00Z' }],
        ['invalid price', { ticketPrice: '125.5' }],
        ['invalid capacity', { totalSeats: 0 }],
        ['client-provided ID', { id: randomUUID() }],
        ['client-provided availability', { availableSeats: 50 }],
        ['client-provided createdAt', { createdAt: '2030-01-01T00:00:00Z' }],
        ['client-provided updatedAt', { updatedAt: '2030-01-01T00:00:00Z' }],
        ['unknown field', { unknown: true }],
      ])('rejects %s', async (_label, body) => {
        await patch(event.id).send(body).expect(400);
      });
    });

    describe('POST /api/v1/events', () => {
      const path = '/api/v1/events';
      const eventCode = `event-e2e-${randomUUID()}`;
      const event = {
        eventCode,
        name: 'Summer Concert',
        venue: 'Civic Hall',
        category: 'Music',
        eventDate: new Date(Date.now() + 86_400_000).toISOString(),
        ticketPrice: 125.5,
        totalSeats: 50,
      };

      afterEach(async () => {
        await app.get(PrismaService).event.deleteMany({ where: { eventCode } });
      });

      it('lets an ADMIN create an event and returns its persisted seat inventory', async () => {
        const response = await request(app.getHttpServer())
          .post(path)
          .set('Authorization', `Bearer ${tokens.ADMIN}`)
          .send(event)
          .expect(201);

        const stored = await app
          .get(PrismaService)
          .event.findUniqueOrThrow({ where: { eventCode } });
        expect(response.body).toEqual({
          ...event,
          id: stored.id,
          description: '',
          ticketPrice: '125.5',
          availableSeats: event.totalSeats,
          createdAt: stored.createdAt.toISOString(),
          updatedAt: stored.updatedAt.toISOString(),
        });
        expect(stored.availableSeats).toBe(event.totalSeats);
      });

      it('forbids a USER from creating an event', async () => {
        await request(app.getHttpServer())
          .post(path)
          .set('Authorization', `Bearer ${tokens.USER}`)
          .send(event)
          .expect(403);
      });

      it('requires authentication', async () => {
        await request(app.getHttpServer()).post(path).send(event).expect(401);
      });

      it('returns one success and one conflict for concurrent inserts with the same event code', async () => {
        const responses = await Promise.all(
          [1, 2].map(() =>
            request(app.getHttpServer())
              .post(path)
              .set('Authorization', `Bearer ${tokens.ADMIN}`)
              .send({ ...event, description: 'Outdoor show' }),
          ),
        );
        expect(
          responses.map(({ status }) => status).sort((a, b) => a - b),
        ).toEqual([201, 409]);
        const stored = await app
          .get(PrismaService)
          .event.findMany({ where: { eventCode } });
        expect(stored).toHaveLength(1);
        expect(stored[0].description).toBe('Outdoor show');
      });

      it.each([
        ['past event date', { eventDate: '2000-01-01T00:00:00.000Z' }],
        ['blank name', { name: ' ' }],
        ['client-specified availability', { availableSeats: 20 }],
        ['an embedded null in the name', { name: 'Concert\u0000name' }],
        ['price outside the storage range', { ticketPrice: 10_000_000_000 }],
        ['price smaller than one cent', { ticketPrice: 1e-7 }],
        ['seat count outside the storage range', { totalSeats: 2_147_483_648 }],
      ])('rejects %s without creating an event', async (_label, overrides) => {
        await request(app.getHttpServer())
          .post(path)
          .set('Authorization', `Bearer ${tokens.ADMIN}`)
          .send({ ...event, ...overrides })
          .expect(400);
        await expect(
          app.get(PrismaService).event.count({ where: { eventCode } }),
        ).resolves.toBe(0);
      });
    });
  });

  afterAll(async () => {
    try {
      if (eventReaderId) {
        await app.get(PrismaService).user.deleteMany({
          where: { email: eventReaderEmail },
        });
      }
    } finally {
      await app?.close();
      jest.restoreAllMocks();
    }
  });
});
