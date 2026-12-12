import {
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import {
  connectVerifiedTestDatabase,
  disconnectTestDatabase,
} from './test-database-identity';
import { loadTestDatabaseUrl } from './test-database-url';

function loadDatabaseUrl(testing: boolean): string {
  if (testing) return loadTestDatabaseUrl();

  const datasourceUrl =
    process.env.DATABASE_URL ??
    (existsSync('.env')
      ? parseEnv(readFileSync('.env', 'utf8')).DATABASE_URL
      : undefined);
  if (!datasourceUrl) {
    throw new Error(
      'DATABASE_URL must be configured in apps/api/.env or the environment',
    );
  }
  return datasourceUrl;
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly testing: boolean;
  private testInitialization?: Promise<string>;
  private testShutdown?: Promise<void>;

  constructor() {
    const testing = process.env.NODE_ENV === 'test';
    super({ datasourceUrl: loadDatabaseUrl(testing) });
    this.testing = testing;
  }

  async onModuleInit(): Promise<void> {
    if (!this.testing) return this.$connect();
    if (this.testShutdown) throw new Error('Test database has shut down');

    this.testInitialization ??= connectVerifiedTestDatabase(this);
    await this.testInitialization;
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.testing) return this.$disconnect();

    // Failed initialization already disconnects before it rejects.
    this.testShutdown ??=
      this.testInitialization?.then(
        () => disconnectTestDatabase(this),
        () => undefined,
      ) ?? Promise.resolve();
    await this.testShutdown;
  }
}
