import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import { getRounds } from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { verifyPassword } from '../src/users/password';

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
      'Registration route tests require the local PostgreSQL test database on port 5433',
    );
  }
  return url.href;
}

describe('Registration route compatibility', () => {
  const assessmentPath = '/api/auth/register';
  const existingPath = '/api/v1/users/register';
  let app: INestApplication<App>;
  let db: PrismaService | undefined;
  let user: { name: string; email: string; password: string };
  let invalidEmail: string;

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

    const prisma = app.get(PrismaService);
    await expect(prisma.$queryRaw`
      SELECT current_database() AS name, inet_server_port() AS port,
             to_regclass('public."User"') IS NOT NULL AS "hasUser"
    `).resolves.toEqual([
      { name: 'event_ticket_booking_test', port: 5433, hasUser: true },
    ]);
    db = prisma;
  });

  beforeEach(() => {
    invalidEmail = `registration-route-${randomUUID()}`;
    user = {
      name: 'Ada Lovelace',
      email: `${invalidEmail}@example.invalid`,
      password: 'valid-registration-test-password',
    };
  });

  afterEach(async () => {
    if (db) {
      await db.user.deleteMany({
        where: { email: { in: [user.email, invalidEmail] } },
      });
    }
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      jest.restoreAllMocks();
    }
  });

  function register(path: string, payload: typeof user = user) {
    return request(app.getHttpServer()).post(path).send(payload);
  }

  it.each([assessmentPath, existingPath])(
    'POST %s stores a bcrypt hash and returns only the public USER fields',
    async (path) => {
      const response = await register(path).expect(201);
      const stored = await app.get(PrismaService).user.findUniqueOrThrow({
        where: { email: user.email },
      });

      expect(stored.role).toBe(Role.USER);
      expect(stored.password).not.toBe(user.password);
      expect(getRounds(stored.password)).toBe(12);
      await expect(
        verifyPassword(user.password, stored.password),
      ).resolves.toBe(true);
      expect(response.body).toEqual({
        id: stored.id,
        name: user.name,
        email: user.email,
        role: Role.USER,
        createdAt: stored.createdAt.toISOString(),
      });
      expect(response.text).not.toContain(stored.password);
      expect(response.text).not.toContain(user.password);
    },
  );

  it.each([
    ['invalid email', () => ({ email: invalidEmail })],
    ['blank name', () => ({ name: ' ' })],
    ['short password', () => ({ password: 'short' })],
    ['client-supplied role', () => ({ role: Role.ADMIN })],
  ] as const)(
    'rejects %s with the existing validation response',
    async (_label, override) => {
      const payload = { ...user, ...override() };
      const existing = await register(existingPath, payload).expect(400);
      const assessment = await register(assessmentPath, payload).expect(400);
      expect(assessment.body).toEqual(existing.body);
      await expect(
        app
          .get(PrismaService)
          .user.findUnique({ where: { email: payload.email } }),
      ).resolves.toBeNull();
    },
  );

  it('rejects an email already registered through the existing route', async () => {
    await register(existingPath).expect(201);
    const prisma = app.get(PrismaService);
    const before = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
    });

    const existing = await register(existingPath).expect(409);
    const assessment = await register(assessmentPath).expect(409);
    expect(assessment.body).toEqual(existing.body);
    await expect(
      prisma.user.findUnique({ where: { email: user.email } }),
    ).resolves.toEqual(before);
  });
});
