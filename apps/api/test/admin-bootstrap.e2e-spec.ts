import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma, PrismaClient, Role } from '@prisma/client';
import { getRounds } from 'bcrypt';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { verifyPassword } from '../src/users/password';
import { openVerifiedFixtureDatabase } from './helpers/verified-fixture-database';

jest.mock('@nestjs/observe', () => ({
  createObserveModule: () => ({
    ObserveModule: { forRoot: () => ({ module: class TestObserveModule {} }) },
  }),
}));

jest.setTimeout(30_000);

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
    [...url.searchParams.keys()].some((key) => key !== 'schema')
  ) {
    throw new Error(
      'Admin bootstrap tests require the local PostgreSQL test database',
    );
  }
  return url;
}

describe('Local first-admin bootstrap', () => {
  const schema = `admin_bootstrap_${randomUUID().replaceAll('-', '')}`;
  const account = {
    name: 'Bootstrap Test Admin',
    email: `${schema}@example.invalid`,
    password: randomUUID(),
  };
  let app: INestApplication<App> | undefined;
  let fixtureDb: PrismaClient;
  let db: PrismaClient;
  let createdSchema = false;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    fixtureDb = await openVerifiedFixtureDatabase(url.href);
    await expect(fixtureDb.$queryRaw`
      SELECT current_database() AS name, inet_server_port() AS port
    `).resolves.toEqual([{ name: 'event_ticket_booking_test', port: 5433 }]);

    await fixtureDb.$executeRaw`CREATE SCHEMA ${Prisma.raw(schema)}`;
    createdSchema = true;
    url.searchParams.set('schema', schema);
    const testUrl = url.href;
    db = await openVerifiedFixtureDatabase(testUrl, schema);
    await expect(db.$queryRaw`
      SELECT current_database() AS name, current_schema() AS schema
    `).resolves.toEqual([{ name: 'event_ticket_booking_test', schema }]);

    const userMigration = readFileSync(
      'prisma/migrations/20261211093534_add_user_model/migration.sql',
      'utf8',
    );
    await fixtureDb.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL search_path TO ${Prisma.raw(schema)}`;
      for (const statement of userMigration
        .split(';')
        .filter((sql) => sql.trim())) {
        await tx.$executeRaw(Prisma.raw(statement));
      }
    });
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: testUrl,
      TEST_DATABASE_URL: testUrl,
      JWT_SECRET: randomUUID(),
      JWT_EXPIRES_IN_SECONDS: '120',
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Use the client already verified against this suite's disposable schema.
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(async () => {
    if (app) await db.user.deleteMany();
  });

  afterAll(async () => {
    try {
      await app?.close();
      await db?.$disconnect();
      if (createdSchema) {
        // Only the disposable schema created by this suite is removed.
        await fixtureDb.$executeRaw`DROP SCHEMA ${Prisma.raw(schema)} CASCADE`;
      }
    } finally {
      await fixtureDb?.$disconnect();
      jest.restoreAllMocks();
    }
  });

  function bootstrap(input = account, args = ['--confirm'], debug?: string) {
    const entry = 'src/cli/bootstrap-admin.ts';
    if (!existsSync(entry)) {
      throw new Error('Local admin bootstrap CLI is missing');
    }
    const result = spawnSync(
      process.execPath,
      [
        '-r',
        require.resolve('ts-node/register/transpile-only'),
        entry,
        ...args,
      ],
      {
        env:
          debug === undefined ? process.env : { ...process.env, DEBUG: debug },
        input: JSON.stringify(input),
        encoding: 'utf8',
        timeout: 15_000,
      },
    );
    if (result.error)
      throw new Error('Could not run the local admin bootstrap CLI');
    const output = result.stdout + result.stderr;
    expect(output.includes(input.password)).toBe(false);
    return { status: result.status, stderr: result.stderr, output };
  }

  function http() {
    if (!app) throw new Error('Bootstrap test app is unavailable');
    return request(app.getHttpServer());
  }

  it('creates an ADMIN with a cost-12 bcrypt hash and supports login without exposing it', async () => {
    expect(bootstrap().status).toBe(0);
    const user = await db.user.findUniqueOrThrow({
      where: { email: account.email },
    });
    expect(user).toMatchObject({ name: account.name, role: Role.ADMIN });
    expect(getRounds(user.password)).toBe(12);
    await expect(verifyPassword(account.password, user.password)).resolves.toBe(
      true,
    );

    const { body } = await http()
      .post('/api/auth/login')
      .send({ email: account.email, password: account.password })
      .expect(200);
    expect(body).toMatchObject({ id: user.id, role: Role.ADMIN });
    expect(body).not.toHaveProperty('password');
    expect(JSON.stringify(body).includes(user.password)).toBe(false);
  });

  it('requires explicit confirmation and creates no user without it', async () => {
    const result = bootstrap(account, []);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/--confirm/);
    await expect(db.user.count()).resolves.toBe(0);
  });

  it('rejects invalid credentials without creating a user', async () => {
    const result = bootstrap({ ...account, email: 'invalid-email' });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/invalid/i);
    await expect(db.user.count()).resolves.toBe(0);
  });

  it('refuses both a retry with changed credentials and an attempt to create a second admin', async () => {
    expect(bootstrap().status).toBe(0);
    const before = await db.user.findMany();
    for (const input of [
      { ...account, password: randomUUID() },
      { ...account, email: `second-${account.email}` },
    ]) {
      const result = bootstrap(input);
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/admin.*already/i);
    }
    await expect(db.user.findMany()).resolves.toEqual(before);
  });

  it('cannot bootstrap over an existing USER and leaves the account intact after the insert fails', async () => {
    await http().post('/api/auth/register').send(account).expect(201);
    const before = await db.user.findMany();
    const result = bootstrap({ ...account, password: randomUUID() });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/email.*already/i);
    await expect(db.user.findMany()).resolves.toEqual(before);
  });

  describe('credential logging with Prisma diagnostics', () => {
    const debug = 'prisma:client';

    function expectRedactedOutput(
      output: string,
      password: string,
      storedHash?: string,
    ) {
      const databaseUrl = process.env.TEST_DATABASE_URL;
      if (!databaseUrl)
        throw new Error('The disposable database URL is missing');

      // A failed insert can log a new hash that PostgreSQL never persisted.
      const bcryptHash = /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/;
      expect({
        plaintextPasswordAppears: output.includes(password),
        storedHashAppears:
          storedHash === undefined ? false : output.includes(storedHash),
        bcryptHashAppears: bcryptHash.test(output),
        databaseUrlAppears: output.includes(databaseUrl),
      }).toEqual({
        plaintextPasswordAppears: false,
        storedHashAppears: false,
        bcryptHashAppears: false,
        databaseUrlAppears: false,
      });
    }

    it('keeps credentials out of stdout and stderr after a successful bootstrap', async () => {
      const { status, output } = bootstrap(account, ['--confirm'], debug);
      expect(status).toBe(0);
      const user = await db.user.findUniqueOrThrow({
        where: { email: account.email },
      });
      await expect(
        verifyPassword(account.password, user.password),
      ).resolves.toBe(true);

      expectRedactedOutput(output, account.password, user.password);
    });

    it('keeps credentials out of stdout and stderr when input is invalid', async () => {
      const input = { ...account, email: 'invalid-email' };
      const { status, output } = bootstrap(input, ['--confirm'], debug);
      expect(status).toBe(1);
      expect(await db.user.count()).toBe(0);

      expectRedactedOutput(output, input.password);
    });

    it('keeps credentials out of stdout and stderr when an occupied email rejects the insert', async () => {
      await http().post('/api/auth/register').send(account).expect(201);
      const existing = await db.user.findUniqueOrThrow({
        where: { email: account.email },
      });
      const input = { ...account, password: randomUUID() };
      const { status, output } = bootstrap(input, ['--confirm'], debug);
      expect(status).toBe(1);
      const current = await db.user.findUniqueOrThrow({
        where: { email: account.email },
      });
      expect(current.id).toBe(existing.id);
      expect(current.role).toBe(Role.USER);
      expect(current.password === existing.password).toBe(true);

      expectRedactedOutput(output, input.password, existing.password);
    });
  });

  it('keeps public registration USER-only and rejects an injected ADMIN role', async () => {
    await http()
      .post('/api/auth/register')
      .send({ ...account, role: Role.ADMIN })
      .expect(400);
    await expect(db.user.count()).resolves.toBe(0);

    const { body } = await http()
      .post('/api/auth/register')
      .send(account)
      .expect(201);
    expect(body).toMatchObject({ role: Role.USER });
    expect(body).not.toHaveProperty('password');
    await expect(
      db.user.findUnique({ where: { email: account.email } }),
    ).resolves.toMatchObject({ role: Role.USER });
  });
});
