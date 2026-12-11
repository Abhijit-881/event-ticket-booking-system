import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role, type Prisma } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { verifyPassword } from '../users/password';
import { AuthService } from './auth.service';

jest.mock('../users/password');

describe('AuthService', () => {
  const credentials = { email: 'ada@example.com', password: 'test-password' };
  const publicUser = {
    id: '691e5661-5384-4735-bdac-c72946b394fd',
    name: 'Ada Lovelace',
    email: credentials.email,
    role: Role.USER,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  const storedHash = 'test-stored-hash';
  const findUnique = jest.fn<
    Promise<(typeof publicUser & { password: string }) | null>,
    [Prisma.UserFindUniqueArgs]
  >();
  const verify = jest.mocked(verifyPassword);
  const signAsync = jest.fn<Promise<string>, [{ sub: string }]>();
  let service: AuthService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: { user: { findUnique } } },
        { provide: JwtService, useValue: { signAsync } },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  it('signs only the user ID after verifying the password and returns the public fields', async () => {
    findUnique.mockResolvedValue({ ...publicUser, password: storedHash });
    verify.mockResolvedValue(true);
    signAsync.mockResolvedValue('signed-access-token');

    const result = await service.login(credentials);

    expect(findUnique).toHaveBeenCalledWith({
      where: { email: credentials.email },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        password: true,
      },
    });
    expect(verify).toHaveBeenCalledWith(credentials.password, storedHash);
    expect(signAsync).toHaveBeenCalledTimes(1);
    expect(signAsync).toHaveBeenCalledWith({ sub: publicUser.id });
    expect(result).toEqual({
      ...publicUser,
      accessToken: 'signed-access-token',
    });
    expect(JSON.stringify(result)).not.toContain(storedHash);
    expect(JSON.stringify(result)).not.toContain(credentials.password);
  });

  it('returns a generic unauthorized error for an incorrect password', async () => {
    findUnique.mockResolvedValue({ ...publicUser, password: storedHash });
    verify.mockResolvedValue(false);

    await expect(service.login(credentials)).rejects.toEqual(
      new UnauthorizedException('Invalid email or password'),
    );
    expect(verify).toHaveBeenCalledWith(credentials.password, storedHash);
    expect(signAsync).not.toHaveBeenCalled();
  });

  it('performs a bcrypt check and returns the same generic error for an unknown email', async () => {
    findUnique.mockResolvedValue(null);
    verify.mockResolvedValue(true);

    await expect(service.login(credentials)).rejects.toEqual(
      new UnauthorizedException('Invalid email or password'),
    );
    expect(verify).toHaveBeenCalledTimes(1);
    expect(signAsync).not.toHaveBeenCalled();
    expect(verify).toHaveBeenCalledWith(
      credentials.password,
      expect.stringMatching(/^\$2[ab]\$12\$[./A-Za-z0-9]{53}$/),
    );
  });
});
