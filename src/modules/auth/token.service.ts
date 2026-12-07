import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
import type { AppConfig } from '../../config/app-config';

const AUDIENCE = 'wxr-api';

/** Claims inside an access token. Role and status are re-read from the database on every request. */
export interface AccessClaims {
  /** User id */
  sub: string;
  /** Session id (revoking the session invalidates the token at once) */
  sid: string;
  typ: 'access';
}

/** Signs and verifies short-lived HS256 access tokens. */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  private readonly secret: string;
  private readonly issuer: string;
  readonly accessTtlSeconds: number;

  constructor(
    private readonly jwt: JwtService,
    @Inject(ConfigService) config: AppConfig,
  ) {
    const configured = config.get('JWT_ACCESS_SECRET', { infer: true });
    if (!configured)
      this.logger.warn(
        'JWT_ACCESS_SECRET is not set: using a random secret, so access tokens end on restart (clients refresh). Set it in .env.',
      );
    // Production refuses to start without it (src/config/env.ts).
    this.secret = configured ?? randomBytes(48).toString('base64url');
    this.issuer = new URL(config.get('APP_URL', { infer: true })).origin;
    this.accessTtlSeconds =
      config.get('ACCESS_TOKEN_TTL_MINUTES', { infer: true }) * 60;
  }

  sign(userId: string, sessionId: string): Promise<string> {
    const claims: AccessClaims = { sub: userId, sid: sessionId, typ: 'access' };
    return this.jwt.signAsync(claims, {
      secret: this.secret,
      algorithm: 'HS256',
      expiresIn: this.accessTtlSeconds,
      issuer: this.issuer,
      audience: AUDIENCE,
    });
  }

  /** Returns the claims, or null when the token is malformed, forged or expired. */
  async verify(
    token: string,
  ): Promise<{ claims: AccessClaims } | { expired: true } | null> {
    if (!token || token.length > 2048) return null;
    try {
      const claims = await this.jwt.verifyAsync<AccessClaims>(token, {
        secret: this.secret,
        algorithms: ['HS256'],
        issuer: this.issuer,
        audience: AUDIENCE,
      });
      if (
        claims.typ !== 'access' ||
        typeof claims.sub !== 'string' ||
        typeof claims.sid !== 'string'
      )
        return null;
      return { claims };
    } catch (e) {
      return (e as Error).name === 'TokenExpiredError'
        ? { expired: true }
        : null;
    }
  }
}
