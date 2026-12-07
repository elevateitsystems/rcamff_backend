import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginLimiter } from './login-limiter.service';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';
import { TokenService } from './token.service';

/** Access/refresh tokens, sessions, passwords and the /auth endpoints. Guards are registered globally in AppModule. */
@Global()
@Module({
  imports: [JwtModule.register({})], // secret and options are passed per call by TokenService
  controllers: [AuthController],
  providers: [
    SessionService,
    TokenService,
    PasswordService,
    LoginLimiter,
    AuthService,
  ],
  exports: [SessionService, TokenService, PasswordService, AuthService],
})
export class AuthModule {}
