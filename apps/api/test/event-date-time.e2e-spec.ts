import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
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

function localTestDatabaseUrl() {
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
    [...url.searchParams].some(
      ([key, value]) => key !== 'schema' || value !== 'public',
    ) ||
    url.searchParams.getAll('schema').length > 1
  ) {
    throw new Error(
      'Event date tests require the local PostgreSQL test database',
    );
  }
  return url.href;
}

describe('Event date and time', () => {
  const now = Date.parse('2090-02-01T00:00:00.000Z');
  const utc = '2090-02-20T10:00:00.123Z';
  const offset = '2090-02-20T15:30:00.123+05:30';
  const hourOnlyOffset = '2090-02-20T15:00:00.123+05';
  const tag = `event-date-${randomUUID()}`;
  const email = `${tag}@example.invalid`;
  let app: INestApplication<App> | undefined;
  let db: PrismaService;
  let verified = false;
  let adminId: string;
  let httpServer: App;
  let clock: jest.SpiedFunction<typeof Date.now>;

  beforeAll(async () => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'test',
      TEST_DATABASE_URL: localTestDatabaseUrl(),
      JWT_SECRET: randomUUID(),
      JWT_EXPIRES_IN_SECONDS: '120',
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    httpServer = app.getHttpServer();
    db = app.get(PrismaService);
    await expect(db.$queryRaw`
      SELECT current_database() AS name, inet_server_port() AS port,
             current_schema() AS schema
    `).resolves.toEqual([
      { name: 'event_ticket_booking_test', port: 5433, schema: 'public' },
    ]);
    verified = true;
    const admin = await db.user.create({
      data: {
        name: 'Event date tester',
        email,
        password: 'unused-test-fixture',
        role: Role.ADMIN,
      },
    });
    adminId = admin.id;
  });

  beforeEach(() => {
    clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  });

  afterEach(() => {
    clock?.mockRestore();
  });

  afterAll(async () => {
    try {
      if (verified) {
        const events = { eventCode: { startsWith: tag } };
        await db.$transaction([
          db.booking.deleteMany({ where: { event: events } }),
          db.event.deleteMany({ where: events }),
          db.user.deleteMany({ where: { email } }),
        ]);
      }
    } finally {
      try {
        await app?.close();
      } finally {
        jest.restoreAllMocks();
      }
    }
  });

  function token() {
    if (!app) throw new Error('Event date test app did not start');
    return app.get(JwtService).sign({ sub: adminId });
  }

  function payload(eventDate: string | null | undefined) {
    return {
      eventCode: `${tag}-${randomUUID()}`,
      eventDate,
      name: tag,
      description: '',
      venue: 'Civic Hall',
      category: 'Music',
      ticketPrice: 19.95,
      totalSeats: 10,
    };
  }

  async function fixture() {
    return db.event.create({
      data: { ...payload(utc), eventDate: new Date(utc) },
    });
  }

  function create(fields: ReturnType<typeof payload>) {
    return request(httpServer)
      .post('/api/events')
      .auth(token(), { type: 'bearer' })
      .send(fields);
  }

  function update(method: 'put' | 'patch', id: string, fields: object) {
    return request(httpServer)
      [method](`/api/v1/events/${id}`)
      .auth(token(), { type: 'bearer' })
      .send(fields);
  }

  async function expectPersistedDate(id: string, iso: string) {
    const event = await db.event.findUniqueOrThrow({ where: { id } });
    expect(event.eventDate.toISOString()).toBe(iso);
  }

  function search(startDate: string, endDate: string, category: string) {
    return request(httpServer)
      .get('/api/events/search')
      .auth(token(), { type: 'bearer' })
      .query({ name: tag, category, startDate, endDate })
      .expect(200);
  }

  it.each([utc, offset])(
    'stores the same instant on POST, PUT, and PATCH for %s',
    async (value) => {
      const fields = payload(value);
      const created = await create(fields).expect(201);
      const { id } = created.body as { id: string };
      expect(created.body).toMatchObject({
        eventDate: utc,
        availableSeats: 10,
      });
      await expectPersistedDate(id, utc);

      const replacement = await update('put', id, {
        ...fields,
        eventDate: '2090-02-21T10:00:00.123Z',
      }).expect(200);
      expect(replacement.body).toMatchObject({
        id,
        eventDate: '2090-02-21T10:00:00.123Z',
      });
      const patched = await update('patch', id, { eventDate: value }).expect(
        200,
      );
      expect(patched.body).toMatchObject({
        id,
        eventDate: utc,
        availableSeats: 10,
      });
      await expectPersistedDate(id, utc);
      const replaced = await update('put', id, fields).expect(200);
      expect(replaced.body).toMatchObject({ id, eventDate: utc });
      await expectPersistedDate(id, utc);
    },
  );

  it.each([
    ['invalid text', 'not-a-date'],
    ['an impossible calendar date', '2090-02-30T10:00:00Z'],
    ['null', null],
    ['empty text', ''],
    ['a past instant', '2090-01-31T23:59:59.999Z'],
    ['the current instant', '2090-02-01T05:30:00+05:30'],
  ] as const)(
    'rejects %s on all writes and preserves the original row',
    async (_label, value) => {
      const original = await fixture();
      const fields = {
        ...payload(value),
        name: 'This name must not be written',
      };
      await create(fields).expect(400);
      await update('put', original.id, fields).expect(400);
      await update('patch', original.id, {
        name: fields.name,
        eventDate: value,
      }).expect(400);
      await expect(
        db.event.findUnique({ where: { id: original.id } }),
      ).resolves.toEqual(original);
      await expect(
        db.event.findUnique({ where: { eventCode: fields.eventCode } }),
      ).resolves.toBeNull();
    },
  );

  it('requires eventDate on POST and PUT, while PATCH can leave it unchanged', async () => {
    const original = await fixture();
    const fields = payload(undefined);
    await create(fields).expect(400);
    await update('put', original.id, fields).expect(400);
    await expect(
      db.event.findUnique({ where: { id: original.id } }),
    ).resolves.toEqual(original);
    await update('patch', original.id, { name: 'Updated name' }).expect(200);
    await expectPersistedDate(original.id, utc);
  });

  it.each([1, 0])(
    'compares the stored instant to search bounds and the booking cutoff (%s ms before start)',
    async (beforeStart) => {
      const event = await db.event.create({
        data: {
          ...payload(utc),
          eventDate: new Date(utc),
          category: randomUUID(),
        },
      });
      const response = await search(utc, offset, event.category);
      expect(response.body).toMatchObject({
        data: [expect.objectContaining({ id: event.id, eventDate: utc })],
        meta: { total: 1 },
      });
      const outside = await search(
        '2090-02-20T10:00:00.124Z',
        '2090-02-20T10:00:01.000Z',
        event.category,
      );
      expect(outside.body).toMatchObject({ data: [], meta: { total: 0 } });

      clock.mockReturnValue(Date.parse(utc) - beforeStart);
      await request(httpServer)
        .post(`/api/events/${event.id}/book`)
        .auth(token(), { type: 'bearer' })
        .send({ tickets: 1 })
        .expect(beforeStart ? 201 : 409);
      await expect(
        db.booking.count({ where: { eventId: event.id } }),
      ).resolves.toBe(beforeStart ? 1 : 0);
      await expect(
        db.event.findUnique({ where: { id: event.id } }),
      ).resolves.toMatchObject({
        availableSeats: beforeStart ? 9 : 10,
      });
    },
  );

  describe('hour-only UTC offset consistency', () => {
    it.each(['post', 'put', 'patch'] as const)(
      'accepts the same +HH timestamp as search on %s',
      async (method) => {
        const original = await db.event.create({
          data: {
            ...payload(utc),
            eventDate: new Date(utc),
            category: randomUUID(),
          },
        });
        const found = await search(
          hourOnlyOffset,
          hourOnlyOffset,
          original.category,
        );
        expect(found.body).toMatchObject({
          data: [expect.objectContaining({ id: original.id, eventDate: utc })],
          meta: { total: 1 },
        });

        const fields = payload(hourOnlyOffset);
        const response =
          method === 'post'
            ? await create(fields)
            : await update(
                method,
                original.id,
                method === 'patch' ? { eventDate: hourOnlyOffset } : fields,
              );
        expect(response.status).toBe(method === 'post' ? 201 : 200);
        expect(response.body).toMatchObject({ eventDate: utc });
        await expectPersistedDate((response.body as { id: string }).id, utc);
      },
    );
  });

  describe('explicit timezone requirement', () => {
    const withoutTimezone = '2090-02-20T15:00:00';
    const withoutTimezoneWithMilliseconds = '2090-02-20T15:00:00.123';

    it('rejects a timezone-less POST without creating an event', async () => {
      const fields = payload(withoutTimezone);
      const response = await create(fields);
      const persisted = await db.event.count({
        where: { eventCode: fields.eventCode },
      });
      expect({ status: response.status, persisted }).toEqual({
        status: 400,
        persisted: 0,
      });
    });

    it('rejects a timezone-less PUT without changing the event', async () => {
      const original = await fixture();
      const response = await update(
        'put',
        original.id,
        payload(withoutTimezoneWithMilliseconds),
      );
      const persisted = await db.event.findUniqueOrThrow({
        where: { id: original.id },
      });
      expect({ status: response.status, persisted }).toEqual({
        status: 400,
        persisted: original,
      });
    });

    it('allows PATCH omission and rejects a timezone-less PATCH without changing the event', async () => {
      const original = await fixture();
      await update('patch', original.id, { name: 'Omission allowed' }).expect(
        200,
      );
      const before = await db.event.findUniqueOrThrow({
        where: { id: original.id },
      });
      expect(before).toMatchObject({
        name: 'Omission allowed',
        eventDate: original.eventDate,
      });

      const response = await update('patch', original.id, {
        name: 'This name must not be written',
        eventDate: withoutTimezone,
      });
      const persisted = await db.event.findUniqueOrThrow({
        where: { id: original.id },
      });
      expect({ status: response.status, persisted }).toEqual({
        status: 400,
        persisted: before,
      });
    });

    it.each(['startDate', 'endDate'] as const)(
      'rejects a timezone-less full timestamp in %s',
      async (bound) => {
        const response = await request(httpServer)
          .get('/api/events/search')
          .auth(token(), { type: 'bearer' })
          .query({ name: tag, [bound]: withoutTimezoneWithMilliseconds });
        expect(response.status).toBe(400);
      },
    );

    it('finds the same instant with hour-only positive and negative offsets', async () => {
      const fields = { ...payload(hourOnlyOffset), category: randomUUID() };
      const created = await create(fields).expect(201);
      const { id } = created.body as { id: string };
      const negativeOffset = '2090-02-20T06:00:00.123-04';
      const negativeFullOffset = '2090-02-20T06:00:00.123-04:00';
      await update('patch', id, { eventDate: negativeOffset }).expect(200);
      await update('put', id, {
        ...fields,
        eventDate: negativeFullOffset,
      }).expect(200);
      await expectPersistedDate(id, utc);
      const response = await search(
        negativeOffset,
        hourOnlyOffset,
        fields.category,
      );
      expect(response.body).toMatchObject({
        data: [expect.objectContaining({ id, eventDate: utc })],
        meta: { total: 1 },
      });
    });

    it('keeps both UTC day boundaries inclusive for date-only search', async () => {
      const date = '2090-02-20';
      const category = randomUUID();
      const rows = [];
      for (const value of [
        '2090-02-19T23:59:59.999Z',
        '2090-02-20T00:00:00.000Z',
        '2090-02-20T23:59:59.999Z',
        '2090-02-21T00:00:00.000Z',
      ]) {
        rows.push(
          await db.event.create({
            data: { ...payload(value), category, eventDate: new Date(value) },
          }),
        );
      }
      const response = await search(date, date, category);
      expect(response.body).toMatchObject({
        data: [
          expect.objectContaining({
            id: rows[1].id,
            eventDate: rows[1].eventDate.toISOString(),
          }),
          expect.objectContaining({
            id: rows[2].id,
            eventDate: rows[2].eventDate.toISOString(),
          }),
        ],
        meta: { total: 2 },
      });
    });
  });
});
