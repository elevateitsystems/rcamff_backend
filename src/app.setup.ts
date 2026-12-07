import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { join } from 'path';
import { createValidationPipe } from './common/errors/validation.pipe';
import { originCheck } from './common/http/origin-check.middleware';
import { requestContext } from './common/http/request-context.middleware';
import type { AppConfig } from './config/app-config';
import { sessionCookieName } from './modules/auth/session-cookie';

/**
 * All HTTP hardening in one place. Used by main.ts and by the e2e tests,
 * so tests exercise exactly the production middleware stack.
 */
export function configureApp(app: NestExpressApplication) {
  const config = app.get<AppConfig>(ConfigService);
  const isProd = config.get('isProd', { infer: true });
  const secure = config.get('cookieSecure', { infer: true });
  const corsOrigins = config.get('corsOrigins', { infer: true });
  const apiOrigin = new URL(config.get('APP_URL', { infer: true })).origin;

  // Real client IPs behind nginx (used by rate limiting and session metadata).
  app.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));
  app.enableShutdownHooks();
  app.setGlobalPrefix('api');

  // Body size limits protect memory; file uploads use dedicated multipart endpoints.
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '100kb', extended: false });

  app.use(requestContext);
  app.use(
    helmet({
      // Swagger UI needs inline scripts; it is disabled in production by default.
      contentSecurityPolicy: config.get('swaggerEnabled', { infer: true })
        ? false
        : undefined,
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts: isProd ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    }),
  );
  app.use(compression());
  // Public landing page and its assets at "/" (outside the /api prefix).
  app.useStaticAssets(join(process.cwd(), 'public'), { maxAge: '1h' });
  app.use(cookieParser());

  const allowed = new Set(corsOrigins);
  app.enableCors({
    origin: (origin, cb) => cb(null, !origin || allowed.has(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Idempotency-Key', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  });
  app.use(originCheck([...corsOrigins, apiOrigin], sessionCookieName(secure)));
  app.useGlobalPipes(createValidationPipe());
}
