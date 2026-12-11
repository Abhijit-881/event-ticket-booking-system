import { PrismaService } from './prisma.service';

describe('PrismaService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('connects on module initialization and disconnects on application shutdown', async () => {
    jest.replaceProperty(process, 'env', {
      NODE_ENV: 'test',
      TEST_DATABASE_URL:
        'postgresql://user:password@localhost:5433/event_ticket_booking_test',
    });
    const prisma = new PrismaService();
    const connect = jest.spyOn(prisma, '$connect').mockResolvedValue();
    const disconnect = jest.spyOn(prisma, '$disconnect').mockResolvedValue();

    await prisma.onModuleInit();
    expect(connect).toHaveBeenCalledTimes(1);

    await prisma.onApplicationShutdown();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
