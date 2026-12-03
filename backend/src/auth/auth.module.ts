import { Module } from '@nestjs/common';
import { AuthCookies } from './auth-cookies';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthCookies],
  exports: [AuthService, AuthCookies],
})
export class AuthModule {}
