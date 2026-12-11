import { Body, Controller, Post } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { CreateUserDto } from './dto/create-user.dto';
import { UsersService } from './users.service';

@Controller(['api/v1/users', 'api/auth'])
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Public()
  @Post('register')
  register(@Body() user: CreateUserDto) {
    return this.users.register(user);
  }
}
