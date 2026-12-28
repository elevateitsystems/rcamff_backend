import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import helmet from 'helmet';
import { join } from 'path';
import { createValidationPipe } from './common/errors/validation.pipe';
import { clientOriginContext } from './common/http/client-origin';
import { requestContext } from './common/http/request-context.middleware';
import type { AppConfig } from './config/app-config';

/**
 * All HTTP hardening in one place. Used by main.ts and by the e2e tests,
 * so tests exercise exactly the production middleware stack.
 */
export function configureApp(app: NestExpressApplication) {
  const config = app.get<AppConfig>(ConfigService);
  const isProd = config.get('isProd', { infer: true });
  const corsOrigins = config.get('corsOrigins', { infer: true });

  // Real client IPs behind nginx (used by rate limiting and session metadata).
  app.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));
  app.enableShutdownHooks();
  app.setGlobalPrefix('api');

  // Body size limits protect memory; file uploads use dedicated multipart endpoints.
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '100kb', extended: false });

  const allowed = new Set(corsOrigins);
  app.use(requestContext);
  app.use(clientOriginContext(allowed));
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

  // Auth uses `Authorization: Bearer` tokens (no cookies), so cross-site requests carry no
  // credentials and need no CSRF defence; CORS still limits which sites may call the API.
  app.enableCors({
    origin: (origin, cb) => cb(null, !origin || allowed.has(origin)),
    credentials: false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'Idempotency-Key',
      'X-Request-Id',
    ],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  });
  app.useGlobalPipes(createValidationPipe());
}
