import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { loadJwtOptions } from './jwt-options';

@Module({
  imports: [
    PrismaModule,
    JwtModule.registerAsync({ useFactory: loadJwtOptions }),
  ],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
