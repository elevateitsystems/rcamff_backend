import { execSync } from 'child_process';

/**
 * E2E tests run against a separate database: <dev db name>_test.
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
  // Uploads go to a separate MinIO bucket (created on first use).
  process.env.AWS_S3_BUCKET = 'wxr-e2e';
  // Fixed test-only signing secret so tests can craft expired/forged access tokens.
  process.env.JWT_ACCESS_SECRET =
    'e2e-only-access-token-secret-0123456789abcdef';

  execSync('npx prisma migrate deploy', {
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: url.toString() },
  });
}
