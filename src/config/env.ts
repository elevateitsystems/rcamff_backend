import { z } from 'zod';

/** Treat empty strings from .env as "not set". */
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const bool = (fallback: boolean) =>
  z.preprocess(
    (v) =>
      v === '' || v === undefined
        ? fallback
        : String(v).toLowerCase() === 'true',
    z.boolean(),
  );

const url = z.string().url();
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/;

const envSchema = z
  .object({
    APP_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    APP_NAME: z.string().min(1).default('WriteXrayReports'),
    /** Development only: return password reset links in the API response. Never set it on a server. */
    EXPOSE_RESET_LINKS: bool(false),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),

    /** Public URL of this API, e.g. https://api.writexrayreports.com */
    APP_URL: url,
    /** Public URL of the frontend, used in email links and as the default CORS origin. */
    CLIENT_APP_URL: url,
    /** Extra allowed browser origins (comma separated). CLIENT_APP_URL (with and without www) is always allowed. */
    CORS_ORIGINS: optional(z.string()),

    /** Number of reverse proxies in front of the app (nginx = 1). Needed for real client IPs. */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),

    DATABASE_URL: z.string().min(1),

    REDIS_HOST: z.string().min(1).default('127.0.0.1'),
    REDIS_PORT: z.coerce.number().int().default(6379),
    REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
    REDIS_USERNAME: optional(z.string()),
    REDIS_PASSWORD: optional(z.string()),

    // Tokens. Access token = short-lived signed JWT; refresh token = opaque, rotated on every use.
    /** HS256 signing secret for access tokens (min 32 chars). Required in production. */
    JWT_ACCESS_SECRET: optional(z.string().min(32)),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(60)
      .default(15),
    /** Absolute refresh-token (sign-in) lifetime. */
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    /** Signed out after this many days without a refresh. */
    SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(90).default(14),

    // Mail (required in production; in development emails are logged instead of sent)
    MAIL_HOST: optional(z.string()),
    MAIL_PORT: z.coerce.number().int().default(587),
    MAIL_USERNAME: optional(z.string()),
    MAIL_PASSWORD: optional(z.string()),
    MAIL_FROM_ADDRESS: optional(z.string().email()),
    MAIL_FROM_NAME: optional(z.string()),

    SWAGGER_ENABLED: optional(z.string()),

    // Payments (Stripe, AUD). Required in production; without them checkout returns 503.
    STRIPE_SECRET_KEY: optional(z.string().regex(/^(sk|rk)_(test|live)_/)),
    STRIPE_WEBHOOK_SECRET: optional(z.string().startsWith('whsec_')),

    /** Where contact-form messages are forwarded (optional; they are always stored). */
    SUPPORT_EMAIL: optional(z.string().email()),

    // File storage (MinIO or any S3-compatible service). All uploads go here.
    STORAGE_DRIVER: z.enum(['s3']).default('s3'),
    AWS_REGION: z.string().min(1).default('us-east-1'),
    AWS_S3_BUCKET: optional(z.string().min(3).max(63)),
    /** MinIO / custom endpoint, e.g. http://localhost:9000. Omit for AWS S3. */
    AWS_S3_ENDPOINT: optional(url),
    AWS_S3_FORCE_PATH_STYLE: bool(false),
    AWS_ACCESS_KEY_ID: optional(z.string().min(1)),
    AWS_SECRET_ACCESS_KEY: optional(z.string().min(1)),
    /** Public base URL for stored files (CDN or proxy). Default: endpoint/bucket. */
    AWS_S3_PUBLIC_URL: optional(url),

    // AI marking and Radiographic Coach (OpenAI). Without a key, reports cannot be marked
    // (503 MARKING_UNAVAILABLE) and the coach uses its built-in guidance.
    OPENAI_API_KEY: optional(z.string().min(20)),
    OPENAI_MODEL: z.string().min(1).default('gpt-5.4-mini'),
    /** Model used for marking reports. Defaults to OPENAI_MODEL. */
    OPENAI_MARKING_MODEL: optional(z.string().min(1)),
    /** Off: report submissions return 503 MARKING_UNAVAILABLE (there is no rule-based fallback). */
    AI_MARKING_ENABLED: bool(true),
    /** Off: the coach answers from its built-in guidance. */
    AI_COACH_ENABLED: bool(true),
    /** Highest total when the main diagnosis is missed (100 = no cap). */
    MARKING_MAIN_FINDING_CAP: z.coerce
      .number()
      .int()
      .min(0)
      .max(100)
      .default(49),
    /** AI coach replies per student per day, then the built-in guide answers. */
    COACH_DAILY_LIMIT: z.coerce.number().int().min(1).max(10000).default(100),
    /** Coach questions and section checks per student per minute (429 above it). */
    COACH_MINUTE_LIMIT: z.coerce.number().int().min(1).max(1000).default(10),
    /** AI call logs and coach messages are deleted after this many days. */
    AI_LOG_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3650)
      .default(365),
  })
  .transform((e) => {
    const isProd = e.APP_ENV === 'production';
    const client = new URL(e.CLIENT_APP_URL);
    const origins = new Set<string>([client.origin]);
    // example.com and www.example.com are the same site to a visitor, so both may call the API.
    const localClient = LOCAL_HOST.test(client.hostname);
    if (!localClient && !/^[\d.]+$/.test(client.hostname)) {
      const twin = new URL(client.origin);
      twin.hostname = client.hostname.startsWith('www.')
        ? client.hostname.slice(4)
        : `www.${client.hostname}`;
      origins.add(twin.origin);
    }
    for (const o of (e.CORS_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)) {
      origins.add(new URL(o).origin);
    }
    return {
      ...e,
      isProd,
      /**
       * Return reset links in the API response. Anyone who gets one can take over the account, so a
       * wrong or copied .env must not be enough: it also has to be switched on explicitly.
       */
      exposeResetLinks: e.EXPOSE_RESET_LINKS && !isProd && localClient,
      corsOrigins: [...origins],
      swaggerEnabled: bool(!isProd).parse(e.SWAGGER_ENABLED),
      stripeConfigured: Boolean(e.STRIPE_SECRET_KEY && e.STRIPE_WEBHOOK_SECRET),
      storageConfigured: Boolean(
        e.AWS_S3_BUCKET && e.AWS_ACCESS_KEY_ID && e.AWS_SECRET_ACCESS_KEY,
      ),
      mailConfigured: Boolean(
        e.MAIL_HOST &&
          e.MAIL_USERNAME &&
          e.MAIL_PASSWORD &&
          e.MAIL_FROM_ADDRESS,
      ),
    };
  })
  .superRefine((e, ctx) => {
    if (!e.isProd) return;
    const fail = (message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (!e.APP_URL.startsWith('https://'))
      fail('APP_URL must use https:// in production');
    if (!e.CLIENT_APP_URL.startsWith('https://'))
      fail('CLIENT_APP_URL must use https:// in production');
    if (!e.JWT_ACCESS_SECRET)
      fail(
        'JWT_ACCESS_SECRET (at least 32 characters) is required in production',
      );
    if (!e.stripeConfigured)
      fail(
        'STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are required in production',
      );
    if (!e.storageConfigured)
      fail(
        'AWS_S3_BUCKET, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are required in production',
      );
    if (!e.mailConfigured)
      fail(
        'MAIL_HOST, MAIL_USERNAME, MAIL_PASSWORD and MAIL_FROM_ADDRESS are required in production',
      );
  });

export type Env = z.infer<typeof envSchema>;

/** Used by ConfigModule: fails fast at startup with a readable list of problems. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || 'env'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return parsed.data;
}
