import { PrismaClient } from '@prisma/client';
import { connectVerifiedTestDatabase } from '../../src/prisma/test-database-identity';

export async function openVerifiedFixtureDatabase(
  datasourceUrl: string,
  schema = 'public',
): Promise<PrismaClient> {
  const db = new PrismaClient({ datasourceUrl });
  await connectVerifiedTestDatabase(db, schema);
  return db;
}
