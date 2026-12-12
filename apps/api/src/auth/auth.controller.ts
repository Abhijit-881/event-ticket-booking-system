import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthRateLimit } from './auth-rate-limit.guard';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import type { AuthenticatedRequest } from './jwt-auth.guard';
import { Public } from './public.decorator';
import { Roles } from './roles.decorator';

@Controller('api')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @AuthRateLimit('login')
  @Post(['v1/auth/login', 'auth/login'])
  @HttpCode(HttpStatus.OK)
  login(@Body() credentials: LoginDto) {
    return this.auth.login(credentials);
  }

  @Get('v1/auth/me')
  @Roles(Role.ADMIN, Role.USER)
  me(@Req() request: AuthenticatedRequest) {
    return request.user;
  }
}
