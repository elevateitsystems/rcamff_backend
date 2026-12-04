import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginLimiter } from './login-limiter.service';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';

/** Sessions, passwords and the /auth endpoints. Guards are registered globally in AppModule. */
@Global()
@Module({
  controllers: [AuthController],
  providers: [SessionService, PasswordService, LoginLimiter, AuthService],
  exports: [SessionService, PasswordService, AuthService],
})
export class AuthModule {}
