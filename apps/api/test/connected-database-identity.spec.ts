import { PrismaService } from '../src/prisma/prisma.service';

jest.mock('@prisma/client', () => ({
  PrismaClient: class {
    constructor() {
      order.push('construct');
    }
    $connect = connect;
    $queryRaw = query;
    $disconnect = disconnect;
  },
}));

const username = 'identity_fixture_user';
const password = 'identity_fixture_password';
const secret = 'identity_fixture_query_value';
const databaseUrl = `postgresql://${username}:${password}@localhost:5433/event_ticket_booking_test?schema=public&connection_limit=4`;
const valid = {
  database: 'event_ticket_booking_test',
  port: 5433,
  schema: 'public',
  address: '127.0.0.1',
};

const order: string[] = [];
const connect = jest.fn(async () => {
  order.push('connect');
});
const query = jest.fn<
  Promise<unknown>,
  [TemplateStringsArray | { sql: string }]
>();
const disconnect = jest.fn(async () => {
  order.push('disconnect');
});
const createFixture = jest.fn();

describe('connected test database identity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    query.mockReset();
    order.length = 0;
    jest.replaceProperty(process, 'env', {
      NODE_ENV: 'test',
      TEST_DATABASE_URL: databaseUrl,
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it.each(['127.0.0.1', '::1'])(
    'checks identity on %s before initialization resolves',
    async (address) => {
      query.mockImplementationOnce(async () => {
        order.push('query');
        return [{ ...valid, address }];
      });
      const prisma = new PrismaService();
      await prisma.onModuleInit();
      order.push('ready');
      await prisma.onApplicationShutdown();

      expect(order).toEqual([
        'construct',
        'connect',
        'query',
        'ready',
        'disconnect',
      ]);
      const [statement] = query.mock.calls[0];
      const sql = (
        'sql' in statement ? statement.sql : statement.join(' ')
      ).trim();
      expect(sql).toMatch(/^SELECT\b/i);
      for (const identityFunction of [
        'current_database',
        'inet_server_port',
        'current_schema',
        'inet_server_addr',
      ]) {
        expect(sql).toMatch(new RegExp(`\\b${identityFunction}\\s*\\(`, 'i'));
      }
      expect(sql).not.toMatch(
        /\b(?:INSERT|UPDATE|DELETE|TRUNCATE|CREATE|ALTER|DROP)\b/i,
      );
    },
  );

  it.each([
    ['wrong database', [{ ...valid, database: 'event_ticket_booking' }]],
    ['wrong port', [{ ...valid, port: 5432 }]],
    ['wrong schema', [{ ...valid, schema: 'private' }]],
    ['wrong address', [{ ...valid, address: '192.0.2.14' }]],
    ['no rows', []],
    ['missing database', [{ ...valid, database: undefined }]],
    ['missing port', [{ ...valid, port: undefined }]],
    ['missing schema', [{ ...valid, schema: undefined }]],
    ['missing address', [{ ...valid, address: undefined }]],
    ['null row', [null]],
    ['malformed result', { database: valid.database }],
    [
      'identity query error',
      new Error(`${databaseUrl} rejected token=${secret}`),
    ],
  ])('rejects %s, disconnects and blocks fixtures', async (_, result) => {
    query.mockImplementationOnce(async () => {
      order.push('query');
      if (result instanceof Error) throw result;
      return result;
    });
    const prisma = new PrismaService();
    const error: unknown = await prisma
      .onModuleInit()
      .then(createFixture, (cause: unknown) => cause);
    const safeError =
      error instanceof Error &&
      error.message.length > 0 &&
      [databaseUrl, username, password, secret].every(
        (value) => !error.message.includes(value),
      );
    expect({
      order,
      safeError,
      fixtureCalls: createFixture.mock.calls.length,
    }).toEqual({
      order: ['construct', 'connect', 'query', 'disconnect'],
      safeError: true,
      fixtureCalls: 0,
    });
  });
});
