import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { AppConfig } from '../../../config/app-config';
import { AppException } from '../../../common/errors/app.exception';
import {
  ALLOW_SUSPENDED,
  IS_PUBLIC,
  OPTIONAL_AUTH,
} from '../decorators/auth.decorators';
import { clearSessionCookie, sessionCookieName } from '../session-cookie';
import { SessionService } from '../session.service';

/**
 * Global guard: every route requires a valid session unless marked @Public().
 * Suspended accounts are rejected (403 ACCOUNT_SUSPENDED) unless the route is @AllowSuspended().
 */
@Injectable()
export class SessionAuthGuard implements CanActivate {
  private readonly secure: boolean;
  private readonly cookieName: string;

  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.secure = config.get('cookieSecure', { infer: true });
    this.cookieName = sessionCookieName(this.secure);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets))
      return true;

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const token: unknown = req.cookies?.[this.cookieName];
    const optional = this.reflector.getAllAndOverride<boolean>(
      OPTIONAL_AUTH,
      targets,
    );

    if (optional) {
      const auth =
        typeof token === 'string' ? await this.sessions.resolve(token) : null;
      if (auth && auth.status === 'active') req.auth = auth;
      return true;
    }

    if (typeof token !== 'string' || !token)
      throw AppException.unauthenticated();

    const auth = await this.sessions.resolve(token);
    if (!auth) {
      clearSessionCookie(http.getResponse<Response>(), this.secure);
      throw AppException.unauthenticated(
        'Your session has expired. Please log in again.',
      );
    }

    if (
      auth.status === 'suspended' &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_SUSPENDED, targets)
    ) {
      throw AppException.suspended();
    }

    req.auth = auth;
    return true;
  }
}
