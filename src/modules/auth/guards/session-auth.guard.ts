import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import type { AuthContext } from '../auth.types';
import {
  ALLOW_SUSPENDED,
  IS_PUBLIC,
  OPTIONAL_AUTH,
} from '../decorators/auth.decorators';
import { SessionService } from '../session.service';
import { TokenService } from '../token.service';

/** Reads `Authorization: Bearer <access token>`. */
export function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return undefined;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1];
}

/**
 * Global guard: every route requires a valid access token unless marked @Public().
 * The token's session must still be live, so logout, password changes and suspensions apply
 * immediately. Suspended accounts get 403 ACCOUNT_SUSPENDED unless the route is @AllowSuspended().
 */
@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets))
      return true;

    const req = context.switchToHttp().getRequest<Request>();
    const token = bearerToken(req);

    if (this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH, targets)) {
      const auth = token
        ? await this.authenticate(token).catch(() => null)
        : null;
      if (auth && auth.status === 'active') req.auth = auth;
      return true;
    }

    if (!token) throw AppException.unauthenticated();
    const auth = await this.authenticate(token);

    if (
      auth.status === 'suspended' &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_SUSPENDED, targets)
    ) {
      throw AppException.suspended();
    }

    req.auth = auth;
    return true;
  }

  private async authenticate(token: string): Promise<AuthContext> {
    const result = await this.tokens.verify(token);
    if (result && 'expired' in result)
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.TOKEN_EXPIRED,
        'Your access token has expired. Please refresh it and try again.',
      );
    const auth = result
      ? await this.sessions.resolve(result.claims.sid, result.claims.sub)
      : null;
    if (!auth)
      throw AppException.unauthenticated(
        'Your session has ended. Please log in again.',
      );
    return auth;
  }
}
