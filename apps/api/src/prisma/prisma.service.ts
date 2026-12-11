import {
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnApplicationShutdown
{
  constructor() {
    const key =
      process.env.NODE_ENV === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
    const datasourceUrl =
      process.env[key] ??
      (existsSync('.env')
        ? parseEnv(readFileSync('.env', 'utf8'))[key]
        : undefined);

    if (!datasourceUrl) {
      throw new Error(
        `${key} must be configured in apps/api/.env or the environment`,
      );
    }

    super({ datasourceUrl });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
