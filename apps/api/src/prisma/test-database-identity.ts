import type { PrismaClient } from '@prisma/client';

type IdentityClient = Pick<
  PrismaClient,
  '$connect' | '$queryRaw' | '$disconnect'
>;

export async function disconnectTestDatabase(
  client: IdentityClient,
): Promise<void> {
  try {
    await client.$disconnect();
  } catch {
    throw new Error('Test database disconnection failed');
  }
}

export async function connectVerifiedTestDatabase(
  client: IdentityClient,
  expectedSchema = 'public',
): Promise<'127.0.0.1' | '::1'> {
  try {
    await client.$connect();
    const rows = await client.$queryRaw<unknown>`
      SELECT current_database() AS database, inet_server_port() AS port,
             current_schema() AS schema, host(inet_server_addr()) AS address
    `;
    if (!Array.isArray(rows) || rows.length !== 1) throw new Error();

    const row: unknown = rows[0];
    if (
      typeof row !== 'object' ||
      row === null ||
      !(
        'database' in row &&
        'port' in row &&
        'schema' in row &&
        'address' in row
      ) ||
      row.database !== 'event_ticket_booking_test' ||
      row.port !== 5433 ||
      row.schema !== expectedSchema ||
      (row.address !== '127.0.0.1' && row.address !== '::1')
    ) {
      throw new Error();
    }
    return row.address;
  } catch {
    // A cleanup failure must not mask the verification failure or expose driver details.
    await disconnectTestDatabase(client).catch(() => undefined);
    throw new Error('Test database identity verification failed');
  }
}
