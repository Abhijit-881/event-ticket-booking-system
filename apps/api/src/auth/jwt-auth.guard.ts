import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { publicUserSelect, type PublicUser } from '../users/public-user.select';
import { PUBLIC_ROUTE } from './public.decorator';

export type AuthenticatedRequest = Request & { user: PublicUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization ?? '';
    const token = /^Bearer +(\S+)$/i.exec(authorization)?.[1];
    if (!token) {
      throw new UnauthorizedException();
    }

    const claims = await this.jwt
      .verifyAsync<{ sub?: unknown; exp?: unknown }>(token)
      .catch(() => null);
    if (
      typeof claims?.sub !== 'string' ||
      !isUUID(claims.sub) ||
      !Number.isSafeInteger(claims.exp)
    ) {
      throw new UnauthorizedException();
    }

    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      select: publicUserSelect,
    });
    if (!user) {
      throw new UnauthorizedException();
    }

    request.user = user;
    return true;
  }
}
