import {
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { loadTestDatabaseUrl } from './test-database-url';

function loadDatabaseUrl(): string {
  if (process.env.NODE_ENV === 'test') return loadTestDatabaseUrl();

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
  constructor() {
    super({ datasourceUrl: loadDatabaseUrl() });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
