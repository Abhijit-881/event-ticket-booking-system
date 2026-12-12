jest.mock('@prisma/client', () => {
  const runtime = jest.requireActual<
    typeof import('@prisma/client/runtime/library')
  >('@prisma/client/runtime/library');
  return {
    Role: { USER: 'USER', ADMIN: 'ADMIN' },
    Prisma: {
      raw: runtime.raw,
      PrismaClientKnownRequestError: runtime.PrismaClientKnownRequestError,
    },
    PrismaClient: class {
      async $connect() {
        process.stdout.write('IDENTITY_PROBE_CONNECT\n');
      }
      async $queryRaw() {
        process.stdout.write('IDENTITY_PROBE_QUERY\n');
        return [
          {
            database: 'event_ticket_booking',
            port: 5433,
            schema: 'public',
            address: '127.0.0.1',
          },
        ];
      }
      async $disconnect() {
        process.stdout.write('IDENTITY_PROBE_DISCONNECT\n');
      }
      user = {
        create: () => {
          process.stdout.write('IDENTITY_PROBE_MUTATION\n');
          throw new Error('Probe stopped the event-reader fixture write');
        },
      };
    },
  };
});
