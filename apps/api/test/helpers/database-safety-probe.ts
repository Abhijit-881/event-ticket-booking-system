import type { Prisma } from '@prisma/client';

jest.mock('node:fs', () => {
  const fs = jest.requireActual<typeof import('node:fs')>('node:fs');
  return {
    ...fs,
    existsSync: (path: Parameters<typeof fs.existsSync>[0]) =>
      path === '.env' ? false : fs.existsSync(path),
  };
});

jest.mock('@prisma/client', () => ({
  Role: { USER: 'USER', ADMIN: 'ADMIN' },
  Prisma: { raw: jest.requireActual('@prisma/client/runtime/library').raw },
  PrismaClient: class {
    constructor({ datasourceUrl }: Prisma.PrismaClientOptions = {}) {
      const target =
        datasourceUrl ===
        'postgresql://fixture:synthetic@127.0.0.1:5433/event_ticket_booking_test?schema=public'
          ? 'TEST'
          : 'UNVERIFIED';
      // Abort before loading Prisma or opening a connection.
      throw new Error(`DATABASE_SAFETY_PROBE_REACHED_CLIENT_${target}`);
    }
  },
}));
