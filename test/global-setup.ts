import { execSync } from 'child_process';

/**
 * E2E tests run against a separate database: <dev db name>_test.
 * To run suites side by side, give each its own DATABASE_URL (a name ending in _test), E2E_REDIS_DB
 * and E2E_S3_BUCKET.
 * The schema is brought up to date with `prisma migrate deploy` before the suite starts.
 */
export default function globalSetup() {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* CI may provide env vars directly */
  }
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) throw new Error('DATABASE_URL is required for e2e tests');

  const url = new URL(devUrl);
  const dbName = url.pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) url.pathname = `/${dbName}_test`;
  process.env.DATABASE_URL = url.toString();
  process.env.E2E_DATABASE_URL = url.toString();
  // Must be set here: the app reads its settings on import, before any beforeAll. The suites call
  // FLUSHDB, so this must never be the development database (0).
  process.env.REDIS_DB = process.env.E2E_REDIS_DB ?? '15';
  if (process.env.REDIS_DB === '0')
    throw new Error('E2E tests must not use Redis database 0');
  // Uploads go to a separate MinIO bucket (created on first use).
  process.env.AWS_S3_BUCKET = process.env.E2E_S3_BUCKET ?? 'wxr-e2e';
  // A second allowed site, to test that links lead back to the site a request came from.
  process.env.CORS_ORIGINS = 'https://allowed.example';
  // Fixed test-only signing secret so tests can craft expired/forged access tokens.
  process.env.JWT_ACCESS_SECRET =
    'e2e-only-access-token-secret-0123456789abcdef';

  execSync('npx prisma migrate deploy', {
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: url.toString() },
  });
}
