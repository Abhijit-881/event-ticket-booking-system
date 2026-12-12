import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import request, { type Response } from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { hashPassword } from '../src/users/password';

jest.mock('@nestjs/observe', () => ({
  createObserveModule: () => ({
    ObserveModule: { forRoot: () => ({ module: class TestObserveModule {} }) },
  }),
}));

jest.setTimeout(30_000);

const loginPaths = ['/api/auth/login', '/api/v1/auth/login'] as const;
const registerPaths = ['/api/auth/register', '/api/v1/users/register'] as const;
// Proposed per-client budgets for one minute, shared by the aliases of each operation.
const rateWindowSeconds = 60;
const loginLimit = 5;
const registerLimit = 3;

function getTestDatabaseUrl() {
  const localEnv = existsSync('.env')
    ? parseEnv(readFileSync('.env', 'utf8'))
    : {};
  const url = URL.parse(
    process.env.TEST_DATABASE_URL ?? localEnv.TEST_DATABASE_URL ?? '',
  );
  if (
    !url ||
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.port !== '5433' ||
    url.pathname !== '/event_ticket_booking_test' ||
    (url.searchParams.get('schema') ?? 'public') !== 'public' ||
    [...url.searchParams.keys()].some((key) => key !== 'schema') ||
    url.searchParams.getAll('schema').length > 1
  ) {
    throw new Error(
      'Auth rate-limit tests require the local PostgreSQL test database',
    );
  }
  return url.href;
}

describe('Authentication endpoint rate limits', () => {
  const password = randomUUID();
  const wrongPassword = randomUUID();
  let passwordHash: string;
  let prefix: string;
  let app: INestApplication<App> | undefined;
  let db: PrismaService | undefined;
  let clock: jest.SpiedFunction<typeof Date.now> | undefined;

  beforeAll(async () => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'test',
      TEST_DATABASE_URL: getTestDatabaseUrl(),
      JWT_SECRET: randomUUID(),
      JWT_EXPIRES_IN_SECONDS: '120',
    });
    passwordHash = await hashPassword(password);
  });

  beforeEach(async () => {
    prefix = `auth-rate-${randomUUID()}`;
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    const prisma = app.get(PrismaService);
    await expect(prisma.$queryRaw`
      SELECT current_database() AS name, inet_server_port() AS port,
             current_schema() AS schema
    `).resolves.toEqual([
      { name: 'event_ticket_booking_test', port: 5433, schema: 'public' },
    ]);
    db = prisma;

    await db.user.create({
      data: {
        name: 'Rate limit test user',
        email: loginEmail(),
        password: passwordHash,
      },
    });

    // Keep every HTTP request in the same window without faking I/O timers.
    clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now());
  });

  afterEach(async () => {
    clock?.mockRestore();
    try {
      await db?.user.deleteMany({
        where: { email: { startsWith: `${prefix}-` } },
      });
    } finally {
      await app?.close();
      app = undefined;
      db = undefined;
    }
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  function loginEmail() {
    return `${prefix}-login@example.invalid`;
  }

  function http() {
    if (!app) throw new Error('Auth rate-limit test app is unavailable');
    return request(app.getHttpServer());
  }

  function register(path: string, identity = 'register') {
    return http()
      .post(path)
      .send({
        name: 'Rate limit registration',
        email: `${prefix}-${identity}@example.invalid`,
        password,
      });
  }

  function login(path: string, suppliedPassword = password) {
    return http()
      .post(path)
      .send({ email: loginEmail(), password: suppliedPassword });
  }

  function expectSafeRateLimit(response: Response) {
    expect(response.body).toMatchObject({ statusCode: 429 });
    expect(response.body).not.toHaveProperty('stack');
    expect(response.body).not.toHaveProperty('cause');
    for (const secret of [password, wrongPassword, passwordHash]) {
      expect(response.text.includes(secret)).toBe(false);
    }
    expect(
      /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}|PrismaClient|Internal Server Error/i.test(
        response.text,
      ),
    ).toBe(false);

    // Retry-After is optional. If supplied, it must describe a retry within this window.
    const retryAfter = response.header['retry-after'] as string | undefined;
    if (retryAfter !== undefined) {
      const seconds = /^\d+$/.test(retryAfter)
        ? Number(retryAfter)
        : (Date.parse(retryAfter) - Date.now()) / 1000;
      expect(seconds).toBeGreaterThan(0);
      expect(seconds).toBeLessThanOrEqual(rateWindowSeconds);
    }
  }

  it('allows valid login and registration on both aliases below the limits', async () => {
    for (const path of loginPaths) {
      const response = await login(path).expect(200);
      expect(response.body).toMatchObject({ email: loginEmail() });
    }
    for (const [index, path] of registerPaths.entries()) {
      const response = await register(path, `register-${index}`).expect(201);
      expect(response.body).toMatchObject({ role: 'USER' });
    }
  });

  it('limits repeated failed login on both aliases without exhausting registration', async () => {
    const [assessment, legacy] = loginPaths;
    for (let count = 0; count < loginLimit; count++) {
      await login(assessment, wrongPassword).expect(401);
    }
    const onLegacy = await login(legacy, wrongPassword);
    const onAssessment = await login(assessment, wrongPassword);
    await register(registerPaths[0]).expect(201);

    expect([onLegacy.status, onAssessment.status]).toEqual([429, 429]);
    expectSafeRateLimit(onLegacy);
    expectSafeRateLimit(onAssessment);
  });

  it('limits repeated registration on both aliases without exhausting login', async () => {
    const [assessment, legacy] = registerPaths;
    await register(legacy).expect(201);
    for (let count = 1; count < registerLimit; count++) {
      await register(legacy).expect(409);
    }
    const onAssessment = await register(assessment);
    const onLegacy = await register(legacy);
    await login(loginPaths[0]).expect(200);

    expect([onAssessment.status, onLegacy.status]).toEqual([429, 429]);
    expectSafeRateLimit(onAssessment);
    expectSafeRateLimit(onLegacy);
  });

  it('keeps the protected profile route available after repeated failed logins', async () => {
    const response = await login(loginPaths[0]).expect(200);
    const { accessToken } = response.body as { accessToken: string };
    for (let count = 1; count < loginLimit; count++) {
      await login(loginPaths[1], wrongPassword).expect(401);
    }
    const overBudget = await login(loginPaths[0], wrongPassword);

    for (let count = 0; count <= loginLimit; count++) {
      const profile = await http()
        .get('/api/v1/auth/me')
        .auth(accessToken, { type: 'bearer' })
        .expect(200);
      expect(profile.body).toMatchObject({ email: loginEmail() });
    }

    expect(overBudget.status).toBe(429);
    expectSafeRateLimit(overBudget);
  });
});
