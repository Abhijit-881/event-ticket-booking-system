import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { randomUUID } from 'node:crypto';
import { getRounds } from 'bcrypt';
import { verifyPassword } from '../src/users/password';

jest.mock('@nestjs/observe', () => ({
  createObserveModule: () => ({
    ObserveModule: { forRoot: () => ({ module: class TestObserveModule {} }) },
  }),
}));

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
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

  afterAll(async () => {
    await app?.close();
  });
});
