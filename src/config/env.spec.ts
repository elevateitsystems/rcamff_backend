import { validateEnv } from './env';

const base = {
  APP_URL: 'http://localhost:4000',
  CLIENT_APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
};

const prod = {
  ...base,
  APP_ENV: 'production',
  APP_URL: 'https://api.example.com',
  CLIENT_APP_URL: 'https://example.com',
  MAIL_HOST: 'smtp.example.com',
  MAIL_USERNAME: 'u',
  MAIL_PASSWORD: 'p',
  MAIL_FROM_ADDRESS: 'no-reply@example.com',
  STRIPE_SECRET_KEY: 'sk_test_example',
  STRIPE_WEBHOOK_SECRET: 'whsec_example',
  AWS_S3_BUCKET: 'public',
  AWS_ACCESS_KEY_ID: 'key',
  AWS_SECRET_ACCESS_KEY: 'secret',
};

describe('validateEnv', () => {
  it('applies safe development defaults', () => {
    const env = validateEnv(base);
    expect(env).toMatchObject({
      PORT: 4000,
      isProd: false,
      cookieSecure: false,
      swaggerEnabled: true,
    });
    expect(env.corsOrigins).toEqual(['http://localhost:3000']);
  });

  it('treats empty strings as unset', () => {
    expect(
      validateEnv({ ...base, REDIS_PASSWORD: '' }).REDIS_PASSWORD,
    ).toBeUndefined();
  });

  it('merges extra CORS origins as normalised origins', () => {
    const env = validateEnv({
      ...base,
      CORS_ORIGINS: 'https://admin.example.com/, https://www.example.com',
    });
    expect(env.corsOrigins).toEqual([
      'http://localhost:3000',
      'https://admin.example.com',
      'https://www.example.com',
    ]);
  });

  it('forces secure cookies and disables swagger in production', () => {
    const env = validateEnv({ ...prod, COOKIE_SECURE: 'false' });
    expect(env).toMatchObject({
      isProd: true,
      cookieSecure: true,
      swaggerEnabled: false,
    });
  });

  it('rejects plain-http URLs in production', () => {
    expect(() =>
      validateEnv({ ...prod, APP_URL: 'http://api.example.com' }),
    ).toThrow(/APP_URL must use https/);
  });

  it('requires mail settings in production', () => {
    expect(() => validateEnv({ ...prod, MAIL_HOST: '' })).toThrow(/MAIL_HOST/);
  });

  it('requires Stripe keys in production', () => {
    expect(() => validateEnv({ ...prod, STRIPE_WEBHOOK_SECRET: '' })).toThrow(
      /STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are required/,
    );
  });

  it('fails fast with a readable message when required values are missing', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });
});
