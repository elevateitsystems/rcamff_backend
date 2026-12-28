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
  JWT_ACCESS_SECRET: 'x'.repeat(48),
};

describe('validateEnv', () => {
  it('applies safe development defaults', () => {
    const env = validateEnv(base);
    expect(env).toMatchObject({
      PORT: 4000,
      isProd: false,
      swaggerEnabled: true,
      ACCESS_TOKEN_TTL_MINUTES: 15,
      SESSION_TTL_DAYS: 30,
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

  it('allows the site with and without www', () => {
    expect(validateEnv(prod).corsOrigins).toEqual([
      'https://example.com',
      'https://www.example.com',
    ]);
    expect(
      validateEnv({ ...prod, CLIENT_APP_URL: 'https://www.example.com' })
        .corsOrigins,
    ).toEqual(['https://www.example.com', 'https://example.com']);
    expect(
      validateEnv({ ...base, CLIENT_APP_URL: 'http://10.0.0.5:3000' })
        .corsOrigins,
    ).toEqual(['http://10.0.0.5:3000']);
  });

  it('shows reset links in responses only on a local development setup', () => {
    const on = { EXPOSE_RESET_LINKS: 'true' };
    expect(validateEnv({ ...base, ...on }).exposeResetLinks).toBe(true);
    // A development .env copied to a server.
    expect(validateEnv(base).exposeResetLinks).toBe(false);
    expect(validateEnv({ ...prod, ...on }).exposeResetLinks).toBe(false);
    // A server where APP_ENV was forgotten.
    expect(
      validateEnv({ ...base, ...on, CLIENT_APP_URL: 'https://example.com' })
        .exposeResetLinks,
    ).toBe(false);
  });

  it('disables swagger in production', () => {
    const env = validateEnv(prod);
    expect(env).toMatchObject({ isProd: true, swaggerEnabled: false });
  });

  it('requires a strong JWT secret in production', () => {
    expect(() => validateEnv({ ...prod, JWT_ACCESS_SECRET: '' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
    expect(() => validateEnv({ ...prod, JWT_ACCESS_SECRET: 'short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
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
