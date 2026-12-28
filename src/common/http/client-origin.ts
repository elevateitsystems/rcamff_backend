import { AsyncLocalStorage } from 'async_hooks';
import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../../config/app-config';

const requestOrigin = new AsyncLocalStorage<string>();

/** Remembers which site a request came from, if that site is on the CORS allow-list. */
export function clientOriginContext(allowed: ReadonlySet<string>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const origin = req.header('origin');
    if (origin && allowed.has(origin)) requestOrigin.run(origin, next);
    else next();
  };
}

/**
 * Builds links to the frontend (emails, Stripe return pages). A link leads back to the site the
 * person is using; without a known site (webhooks, scripts) it uses CLIENT_APP_URL. Origins that
 * are not allow-listed are ignored, so a forged header cannot put another site in an email.
 */
@Injectable()
export class ClientLinks {
  private readonly fallback: string;

  constructor(@Inject(ConfigService) config: AppConfig) {
    this.fallback = new URL(
      config.get('CLIENT_APP_URL', { infer: true }),
    ).origin;
  }

  to(path: string): string {
    return `${requestOrigin.getStore() ?? this.fallback}${path}`;
  }
}

@Global()
@Module({ providers: [ClientLinks], exports: [ClientLinks] })
export class ClientLinksModule {}
