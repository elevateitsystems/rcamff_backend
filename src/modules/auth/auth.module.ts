import { Global, Module } from '@nestjs/common';
import { SessionService } from './session.service';

/**
 * Phase 0: session infrastructure + guards (registered globally in AppModule).
 * Phase 1 adds the auth/profile controllers here.
 */
@Global()
@Module({
  providers: [SessionService],
  exports: [SessionService],
})
export class AuthModule {}
