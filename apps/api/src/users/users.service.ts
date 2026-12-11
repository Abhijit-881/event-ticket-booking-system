import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateUserDto } from './dto/create-user.dto';
import { hashPassword } from './password';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async register({ name, email, password }: CreateUserDto) {
    const passwordHash = await hashPassword(password);

    try {
      return await this.prisma.user.create({
        data: { name, email, password: passwordHash, role: Role.USER },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    }
  }
}
