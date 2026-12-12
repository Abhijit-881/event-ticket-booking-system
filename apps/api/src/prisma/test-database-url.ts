import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function requireTestEnvironment(): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Jest requires NODE_ENV=test');
  }
}

const invalidTarget =
  'TEST_DATABASE_URL must target local PostgreSQL event_ticket_booking_test on port 5433 with the public schema';

export function loadTestDatabaseUrl(): string {
  const value =
    process.env.TEST_DATABASE_URL ??
    (existsSync('.env')
      ? parseEnv(readFileSync('.env', 'utf8')).TEST_DATABASE_URL
      : undefined);
  if (!value) {
    throw new Error('TEST_DATABASE_URL must be configured for database tests');
  }

  // Reject ambiguous syntax before the URL parser can normalize it.
  if (
    !/^postgres(?:ql)?:\/\//i.test(value) ||
    /[\p{Cc}\s#\\]|%(?![0-9a-f]{2})/iu.test(value)
  ) {
    throw new Error(invalidTarget);
  }

  const url = URL.parse(value);
  if (
    !url ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.port !== '5433' ||
    url.pathname !== '/event_ticket_booking_test'
  ) {
    throw new Error(invalidTarget);
  }

  const options = url.searchParams;
  const connectionLimit = options.get('connection_limit');
  if (
    [...options.keys()].some(
      (key) => key !== 'schema' && key !== 'connection_limit',
    ) ||
    options.getAll('schema').length > 1 ||
    (options.get('schema') ?? 'public') !== 'public' ||
    options.getAll('connection_limit').length > 1 ||
    (connectionLimit !== null && !/^\d+$/.test(connectionLimit))
  ) {
    throw new Error(invalidTarget);
  }

  return url.href;
}
