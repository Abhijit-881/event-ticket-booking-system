import { Controller, Get, Req } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { AuthenticatedRequest } from './jwt-auth.guard';
import { Roles } from './roles.decorator';

@Controller('api/v1/admin')
@Roles(Role.ADMIN)
export class AdminController {
  @Get('me')
  me(@Req() request: AuthenticatedRequest) {
    return request.user;
  }
}
