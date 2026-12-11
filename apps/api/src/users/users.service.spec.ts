import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma, Role } from '@prisma/client';
import { compare, getRounds } from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const input = {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    password: 'valid-password',
  };
  const registeredUser = {
    id: '691e5661-5384-4735-bdac-c72946b394fd',
    name: input.name,
    email: input.email,
    role: Role.USER,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  const create = jest.fn<
    Promise<typeof registeredUser>,
    [Prisma.UserCreateArgs]
  >();
  const duplicateEmail = new Prisma.PrismaClientKnownRequestError(
    'Unique constraint failed',
    {
      code: 'P2002',
      clientVersion: Prisma.prismaVersion.client,
      meta: { target: ['email'] },
    },
  );
  let service: UsersService;

  beforeEach(async () => {
    create.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: { user: { create } } },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  it('registers a USER and selects only public fields', async () => {
    create.mockResolvedValue(registeredUser);

    const payload = { ...input, role: Role.ADMIN };
    await expect(service.register(payload)).resolves.toEqual(registeredUser);
    expect(create.mock.calls[0][0].data.role).toBe(Role.USER);
    expect(create.mock.calls[0][0].select).toEqual({
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
    });
  });

  it('stores a bcrypt hash at cost 12', async () => {
    create.mockResolvedValue(registeredUser);

    await service.register(input);

    const hash = create.mock.calls[0][0].data.password;
    expect(hash).not.toBe(input.password);
    expect(getRounds(hash)).toBe(12);
    await expect(compare(input.password, hash)).resolves.toBe(true);
  });

  it('returns a conflict when Prisma rejects a duplicate email', async () => {
    create.mockRejectedValue(duplicateEmail);

    await expect(service.register(input)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('does not persist a password that bcrypt would truncate when called outside the HTTP pipe', async () => {
    create.mockResolvedValue(registeredUser);

    await expect(
      service.register({ ...input, password: 'é'.repeat(37) }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(create).not.toHaveBeenCalled();
  });

  it('returns one success and one conflict when simultaneous inserts collide', async () => {
    create
      .mockResolvedValueOnce(registeredUser)
      .mockRejectedValueOnce(duplicateEmail);

    const results = await Promise.allSettled([
      service.register(input),
      service.register(input),
    ]);

    expect(create).toHaveBeenCalledTimes(2);
    expect(results).toContainEqual({
      status: 'fulfilled',
      value: registeredUser,
    });
    expect(results).toContainEqual({
      status: 'rejected',
      reason: expect.any(ConflictException),
    });
  });
});
