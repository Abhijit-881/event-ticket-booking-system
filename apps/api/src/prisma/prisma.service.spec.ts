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
    const query = jest.spyOn(prisma, '$queryRaw').mockResolvedValue([
      {
        database: 'event_ticket_booking_test',
        port: 5433,
        schema: 'public',
        address: '127.0.0.1',
      },
    ]);
    const disconnect = jest.spyOn(prisma, '$disconnect').mockResolvedValue();

    await Promise.all([prisma.onModuleInit(), prisma.onModuleInit()]);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);

    await Promise.all([
      prisma.onApplicationShutdown(),
      prisma.onApplicationShutdown(),
    ]);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('sanitizes a connection failure even when disconnect also fails', async () => {
    jest.replaceProperty(process, 'env', {
      NODE_ENV: 'test',
      TEST_DATABASE_URL:
        'postgresql://fixture:synthetic@localhost:5433/event_ticket_booking_test',
    });
    const prisma = new PrismaService();
    const connect = jest
      .spyOn(prisma, '$connect')
      .mockRejectedValue(new Error('Connection failed for fixture:synthetic'));
    const query = jest.spyOn(prisma, '$queryRaw').mockResolvedValue([]);
    const disconnect = jest
      .spyOn(prisma, '$disconnect')
      .mockRejectedValue(new Error('Cleanup failed for fixture:synthetic'));

    await expect(prisma.onModuleInit()).rejects.toThrow(
      /^Test database identity verification failed$/,
    );
    await prisma.onApplicationShutdown();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
