import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

jest.mock('@nestjs/observe', () => ({
  createObserveModule: () => ({
    ObserveModule: { forRoot: () => ({ module: class TestObserveModule {} }) },
  }),
}));

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('uses the PostgreSQL 17 test database on port 5433', async () => {
    const prisma = app.get(PrismaService);

    await expect(prisma.$queryRaw`
      SELECT current_database() AS database,
             inet_server_port() AS port,
             current_setting('server_version_num')::int / 10000 AS major
    `).resolves.toEqual([
      { database: 'event_ticket_booking_test', port: 5433, major: 17 },
    ]);
  });

  afterAll(async () => {
    await app?.close();
  });
});
