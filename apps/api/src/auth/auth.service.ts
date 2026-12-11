import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { verifyPassword } from '../users/password';
import { publicUserSelect } from '../users/public-user.select';
import type { LoginDto } from './dto/login.dto';

// Use a cost-12 bcrypt hash so a missing account also incurs verification work.
const DUMMY_PASSWORD_HASH =
  '$2b$12$KJm1IpliHn7k/G/laHpeKO4kIXLF.LCqjHVGMNvJPIU4vOCG8sxDO';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login({ email, password }: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { ...publicUserSelect, password: true },
    });
    const verified = await verifyPassword(
      password,
      user?.password ?? DUMMY_PASSWORD_HASH,
    );

    if (!user || !verified) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const { password: _passwordHash, ...publicUser } = user;
    const accessToken = await this.jwt.signAsync({ sub: user.id });
    return { ...publicUser, accessToken };
  }
}
