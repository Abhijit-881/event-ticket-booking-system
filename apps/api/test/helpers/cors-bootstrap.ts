import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Server } from 'node:http';

// Prisma's generated client can load the API's .env at import time. Preserve
// the child's explicit CORS settings so the missing-config case stays isolated.
const corsKeys = ['CORS_ALLOWED_ORIGINS', 'CORS_ALLOW_CREDENTIALS'] as const;
const corsEnv = corsKeys.map((key) => process.env[key]);
const { PrismaService } =
  require('../../src/prisma/prisma.service') as typeof import('../../src/prisma/prisma.service');
for (const [index, key] of corsKeys.entries()) {
  const value = corsEnv[index];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

// These HTTP cases use routes that can respond without a database query.
PrismaService.prototype.onModuleInit = async () => {};
PrismaService.prototype.onApplicationShutdown = async () => {};

// Run the real entry point, observing startup on an ephemeral loopback port.
NestFactory.create = new Proxy(NestFactory.create.bind(NestFactory), {
  async apply(create, receiver, args) {
    const app = (await Reflect.apply(
      create,
      receiver,
      args,
    )) as INestApplication;
    const server = app.getHttpServer() as Server;
    server.listen = new Proxy(server.listen.bind(server), {
      apply(listen, server, args) {
        const callbacks = args.filter((arg) => typeof arg === 'function');
        return Reflect.apply(listen, server, [0, '127.0.0.1', ...callbacks]);
      },
    });
    server.once('listening', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('The CORS test API did not bind a TCP port');
      }
      process.send?.(address.port);
    });
    return app;
  },
});
