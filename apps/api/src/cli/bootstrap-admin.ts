import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { hashPassword } from '../users/password';

class BootstrapError extends Error {}

function getTarget() {
  const mode = process.env.NODE_ENV;
  if (mode !== undefined && mode !== 'development' && mode !== 'test') {
    throw new BootstrapError(
      'Admin bootstrap is available for local development only.',
    );
  }

  const testing = mode === 'test';
  const configuredUrl = testing
    ? process.env.TEST_DATABASE_URL
    : (process.env.DATABASE_URL ??
      (existsSync('.env')
        ? parseEnv(readFileSync('.env', 'utf8')).DATABASE_URL
        : undefined));
  const url = URL.parse(configuredUrl ?? '');
  const name = testing ? 'event_ticket_booking_test' : 'event_ticket_booking';
  const schema = url?.searchParams.get('schema') ?? 'public';
  if (
    !url ||
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.port !== '5433' ||
    url.pathname !== `/${name}` ||
    url.hash ||
    [...url.searchParams.keys()].some((key) => key !== 'schema') ||
    url.searchParams.getAll('schema').length > 1 ||
    (testing
      ? !/^admin_bootstrap_[0-9a-f]{32}$/.test(schema)
      : schema !== 'public')
  ) {
    throw new BootstrapError(
      'Admin bootstrap requires the configured local PostgreSQL target.',
    );
  }
  return { url: url.href, name, schema };
}

async function readCredentials(): Promise<CreateUserDto> {
  if (process.stdin.isTTY) {
    throw new BootstrapError('Pipe the credentials as JSON through stdin.');
  }
  try {
    const value: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(0)),
    );
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      Object.keys(value).some(
        (key) => !['name', 'email', 'password'].includes(key),
      )
    ) {
      throw new BootstrapError('Invalid bootstrap credentials.');
    }
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });
    return (await pipe.transform(value, {
      type: 'body',
      metatype: CreateUserDto,
    })) as CreateUserDto;
  } catch {
    throw new BootstrapError(
      'Invalid bootstrap credentials. Supply name, email and password.',
    );
  }
}

async function bootstrap() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || args[0] !== '--confirm') {
    throw new BootstrapError(
      'Explicit --confirm is required to create the first administrator.',
    );
  }
  const target = getTarget();
  const { name, email, password } = await readCredentials();
  const hashedPassword = await hashPassword(password);

  // Prisma reads DEBUG during import and can log the serialized query arguments.
  process.env.DEBUG = '';
  process.env.RUST_LOG = 'off';
  const { Prisma, PrismaClient, Role } = await import('@prisma/client');
  const db = new PrismaClient({ datasourceUrl: target.url, log: [] });

  try {
    await db.$transaction(
      async (tx) => {
        const [database] = await tx.$queryRaw<
          {
            name: string;
            schema: string | null;
            port: number;
            address: string;
          }[]
        >`
          SELECT current_database() AS name, current_schema() AS schema,
                 inet_server_port() AS port, host(inet_server_addr()) AS address
        `;
        if (
          database?.name !== target.name ||
          database.schema !== target.schema ||
          database.port !== 5433 ||
          !['127.0.0.1', '::1'].includes(database.address)
        ) {
          throw new BootstrapError(
            'Connected database does not match the local bootstrap target.',
          );
        }

        // Competing bootstrap transactions acquire this lock one at a time.
        // Read Committed lets each subsequent check see the prior commit.
        await tx.$executeRaw`LOCK TABLE "User" IN SHARE ROW EXCLUSIVE MODE`;
        const existingAdmin = await tx.user.findFirst({
          where: { role: Role.ADMIN },
          select: { id: true },
        });
        if (existingAdmin) {
          throw new BootstrapError('An administrator already exists.');
        }
        await tx.user.create({
          data: { name, email, password: hashedPassword, role: Role.ADMIN },
          select: { id: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new BootstrapError('Email is already registered.');
    }
    throw error;
  } finally {
    await db.$disconnect();
  }

  console.log('Administrator created successfully.');
}

void bootstrap().catch((error: unknown) => {
  console.error(
    error instanceof BootstrapError ? error.message : 'Admin bootstrap failed.',
  );
  process.exitCode = 1;
});
