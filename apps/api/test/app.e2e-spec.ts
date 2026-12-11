import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { type Event, Role } from '@prisma/client';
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

    it('is public and returns upcoming events using the default pagination', async () => {
      const response = await request(app.getHttpServer()).get(path).expect(200);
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
          request(app.getHttpServer())
            .get(path)
            .query({ page, limit: 1 })
            .expect(200),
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
      const response = await request(app.getHttpServer())
        .get(path)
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
        const response = await request(app.getHttpServer())
          .get(path)
          .expect(200);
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
      await request(app.getHttpServer()).get(`${path}?${query}`).expect(400);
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
    await app?.close();
    jest.restoreAllMocks();
  });
});
