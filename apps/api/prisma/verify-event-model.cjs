const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Prisma, PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const rollback = new Error('Roll back successful verification');

async function verify() {
  const [database] = await prisma.$queryRaw`
    SELECT current_database() AS name, inet_server_port() AS port,
           to_regclass('public."Event"') IS NOT NULL AS "hasEvent"
  `;
  assert.equal(
    database.name,
    'event_ticket_booking',
    'Expected the development database',
  );
  assert.equal(database.port, 5433, 'Expected PostgreSQL on port 5433');
  assert.equal(database.hasEvent, true, 'Event table is missing');
  assert.ok(prisma.event, 'Regenerate Prisma Client before running this check');

  const data = {
    eventCode: `verify-${randomUUID()}`,
    name: 'Migration verification',
    description: 'Temporary event for schema verification',
    venue: 'Verification venue',
    category: 'Test',
    eventDate: new Date('2030-05-12T14:00:00Z'),
    ticketPrice: new Prisma.Decimal('199.95'),
    totalSeats: 10,
  };

  await assert.rejects(
    prisma.$transaction(async (tx) => {
      const event = await tx.event.create({ data });
      assert.match(
        event.id,
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      assert.equal(event.availableSeats, data.totalSeats);
      assert.equal(event.ticketPrice.toFixed(2), '199.95');
      assert.equal(event.eventDate.toISOString(), data.eventDate.toISOString());
      assert.ok(
        event.createdAt instanceof Date && event.updatedAt instanceof Date,
      );

      const second = await tx.event.create({
        data: {
          ...data,
          eventCode: `${data.eventCode}-explicit`,
          availableSeats: 1,
          updatedAt: new Date('2000-01-01T00:00:00Z'),
        },
      });
      assert.equal(second.availableSeats, data.totalSeats);

      const updated = await tx.event.update({
        where: { id: second.id },
        data: { availableSeats: { decrement: 1 } },
      });
      assert.equal(updated.availableSeats, data.totalSeats - 1);
      assert.equal(updated.totalSeats, data.totalSeats);
      assert.equal(updated.createdAt.getTime(), second.createdAt.getTime());
      assert.ok(updated.updatedAt > second.updatedAt);
      throw rollback;
    }),
    (error) => error === rollback,
  );

  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await tx.event.create({ data });
      await tx.event.create({ data });
    }),
    { code: 'P2002' },
  );

  async function expectConstraint(operation, constraint) {
    await assert.rejects(prisma.$transaction(operation), (error) =>
      error.message.includes(constraint),
    );
  }

  await expectConstraint(
    (tx) =>
      tx.event.create({
        data: { ...data, ticketPrice: new Prisma.Decimal('-0.01') },
      }),
    'Event_ticket_price_nonnegative',
  );
  await expectConstraint(async (tx) => {
    const event = await tx.event.create({ data });
    await tx.$executeRaw`
      UPDATE "Event" SET "ticketPrice" = 'NaN'::numeric
      WHERE "id" = ${event.id}::uuid
    `;
  }, 'Event_ticket_price_nonnegative');
  await expectConstraint(
    (tx) => tx.event.create({ data: { ...data, totalSeats: 0 } }),
    'Event_total_seats_positive',
  );
  for (const availableSeats of [-1, data.totalSeats + 1]) {
    await expectConstraint(async (tx) => {
      const event = await tx.event.create({ data });
      await tx.event.update({
        where: { id: event.id },
        data: { availableSeats },
      });
    }, 'Event_available_seats_in_range');
  }

  const indexes = await prisma.$queryRaw`
    SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'Event'
  `;
  const indexNames = new Set(indexes.map(({ indexname }) => indexname));
  for (const name of [
    'Event_eventCode_key',
    'Event_eventDate_idx',
    'Event_category_eventDate_idx',
  ]) {
    assert.ok(indexNames.has(name), `Missing index: ${name}`);
  }
  assert.equal(
    await prisma.event.count({
      where: { eventCode: { startsWith: data.eventCode } },
    }),
    0,
  );
  console.log(
    'Event model verified on development PostgreSQL. All verification rows rolled back.',
  );
}

verify()
  .catch((error) => {
    console.error(
      error instanceof assert.AssertionError
        ? error.message
        : (error.code ?? error.name),
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
