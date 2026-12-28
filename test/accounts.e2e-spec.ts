import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { REDIS } from '../src/common/redis/redis.module';
import type { MailMessage } from '../src/mail/mail.constants';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct-horse-9';

const student = (over: Record<string, unknown> = {}) => ({
  name: 'Rensy C',
  email: `Student.${Date.now()}.${Math.random().toString(36).slice(2)}@Example.edu`,
  password: PASSWORD,
  accountType: 'student',
  profession: 'Chiropractic',
  institution: 'Murdoch University',
  studyYear: '2',
  acceptedTerms: true,
  acceptedEducationalDisclaimer: true,
  confirmPassword: (over.password as string | undefined) ?? PASSWORD,
  ...over,
});

describe('Accounts (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const sent: MailMessage[] = [];

  const http = () => request(app.getHttpServer());
  /** `auth` is an `Authorization` header value: `Bearer <accessToken>`. */
  const post = (path: string, auth?: string) => {
    const r = http().post(`/api${path}`).set('Origin', ORIGIN);
    return auth ? r.set('Authorization', auth) : r;
  };
  const get = (path: string, auth?: string) => {
    const r = http().get(`/api${path}`);
    return auth ? r.set('Authorization', auth) : r;
  };
  const send = (method: 'patch' | 'put', path: string, auth: string) =>
    http()
      [method](`/api${path}`)
      .set('Origin', ORIGIN)
      .set('Authorization', auth);

  const bearerOf = (res: request.Response) => `Bearer ${res.body.accessToken}`;

  async function registerAndLogin(over: Record<string, unknown> = {}) {
    const body = student(over);
    const reg = await post('/auth/register').send(body).expect(201);
    const res = await post('/auth/login')
      .send({ email: body.email, password: body.password })
      .expect(200);
    return {
      body,
      user: reg.body.user,
      auth: bearerOf(res),
      refreshToken: res.body.refreshToken as string,
    };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
    process.env.APP_ENV = 'test';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: false,
      rawBody: true,
    });
    configureApp(app);
    // One port for the whole suite: a new port per request can hit another suite running in parallel.
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS);
    jest.spyOn(app.get(MailService), 'send').mockImplementation(async (m) => {
      sent.push(m);
    });
    await prisma.user.deleteMany();
  });

  beforeEach(async () => {
    sent.length = 0;
    await redis.flushdb(); // rate-limit counters (Redis DB 15 only)
  });

  afterAll(async () => {
    await prisma.user.deleteMany();
    await app.close();
  });

  // ───────────── Register ─────────────

  describe('POST /auth/register', () => {
    it('creates a student account without signing in', async () => {
      const body = student();
      const res = await post('/auth/register').send(body).expect(201);
      expect(res.headers['set-auth']).toBeUndefined();
      expect(res.body.accessToken).toBeUndefined();
      expect(res.body.user).toEqual({
        id: expect.any(String),
        name: 'Rensy C',
        email: body.email.toLowerCase(),
        role: 'student',
        accountType: 'student',
        profession: 'Chiropractic',
        institution: 'Murdoch University',
        studyYear: '2',
        experience: '',
        goal: '',
        onboarded: true,
        plan: 'free',
        planStartedAt: null,
        status: 'active',
      });
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: res.body.user.id },
        include: { settings: true },
      });
      expect(row.passwordHash).toMatch(/^\$argon2id\$/);
      expect(row.referralCode).toMatch(/^WXR-RENSY-[A-Z2-9]{4}$/);
      expect(row.acceptedTermsAt).toBeInstanceOf(Date);
      expect(row.settings?.dailyGoal).toBe(2);
    });

    it('rejects a duplicate email regardless of case (409 EMAIL_TAKEN)', async () => {
      const body = student();
      await post('/auth/register').send(body).expect(201);
      const res = await post('/auth/register')
        .send({ ...body, email: body.email.toUpperCase() })
        .expect(409);
      expect(res.body.error).toEqual({
        code: 'EMAIL_TAKEN',
        message: 'An account with this email already exists. Try logging in.',
      });
    });

    it.each([
      [{ password: 'short' }, 'Password must be at least 8 characters.'],
      [
        { acceptedTerms: false },
        'Please accept the terms of use and privacy policy.',
      ],
      [
        { acceptedEducationalDisclaimer: undefined },
        'Please confirm you understand the educational disclaimer.',
      ],
      [
        { institution: 'Hogwarts' },
        'Please select an institution from the list.',
      ],
      [{ studyYear: '' }, 'Select your year of study.'],
      [{ profession: 'Lecturer' }, 'Select your field of study.'],
      [{ confirmPassword: 'different-pass' }, 'Passwords do not match.'],
      [{ confirmPassword: undefined }, 'Please confirm your password.'],
      [
        { accountType: 'admin' },
        'Only student accounts can be created at the moment. Educator and healthcare professional accounts are coming soon.',
      ],
      [{ email: 'not-an-email' }, 'Enter a valid email address.'],
    ])('400 for %j', async (over, message) => {
      const res = await post('/auth/register').send(student(over)).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.message).toBe(message);
    });

    it('rejects attempts to set privileged fields (mass assignment)', async () => {
      const res = await post('/auth/register')
        .send(student({ role: 'admin', plan: 'annual' }))
        .expect(400);
      expect(res.body.error.fields).toHaveProperty('role');
    });

    it.each(['educator', 'professional'])(
      'does not open %s sign-up yet',
      async (accountType) => {
        const res = await post('/auth/register')
          .send(student({ accountType }))
          .expect(400);
        expect(res.body.error.fields).toHaveProperty('accountType');
      },
    );

    it('creates a student when accountType is omitted', async () => {
      const res = await post('/auth/register')
        .send(student({ accountType: undefined }))
        .expect(201);
      expect(res.body.user).toMatchObject({
        accountType: 'student',
        studyYear: '2',
      });
    });

    it('rejects fields from other account types', async () => {
      const res = await post('/auth/register')
        .send(student({ experience: '6–10 years' }))
        .expect(400);
      expect(res.body.error.fields).toHaveProperty('experience');
    });

    it('links a valid referral code and rejects an unknown one', async () => {
      const referrer = await post('/auth/register').send(student()).expect(201);
      const { referralCode } = await prisma.user.findUniqueOrThrow({
        where: { id: referrer.body.user.id },
      });
      const res = await post('/auth/register')
        .send(student({ referralCode: referralCode!.toLowerCase() }))
        .expect(201);
      const joined = await prisma.user.findUniqueOrThrow({
        where: { id: res.body.user.id },
      });
      expect(joined.referredById).toBe(referrer.body.user.id);

      const bad = await post('/auth/register')
        .send(student({ referralCode: 'WXR-NOPE-0000' }))
        .expect(400);
      expect(bad.body.error.fields).toHaveProperty('referralCode');
    });
  });

  // ───────────── Login / me / logout ─────────────

  describe('login, me, refresh, logout', () => {
    it('signs in with an access token + refresh token and no auth', async () => {
      const body = student();
      await post('/auth/register').send(body).expect(201);
      const res = await post('/auth/login')
        .send({ email: `  ${body.email.toUpperCase()} `, password: PASSWORD })
        .expect(200);
      expect(res.headers['set-auth']).toBeUndefined();
      expect(res.body).toEqual({
        tokenType: 'Bearer',
        accessToken: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/),
        expiresIn: 900,
        accessTokenExpiresAt: expect.any(String),
        refreshToken: expect.stringMatching(/^[\w-]{43}$/),
        refreshTokenExpiresAt: expect.any(String),
        user: expect.objectContaining({ email: body.email.toLowerCase() }),
      });
      expect(JSON.stringify(res.body)).not.toMatch(/hash|password/i);
      // the JWT carries only ids, never profile data
      const claims = JSON.parse(
        Buffer.from(res.body.accessToken.split('.')[1], 'base64url').toString(),
      );
      expect(Object.keys(claims).sort()).toEqual(
        ['aud', 'exp', 'iat', 'iss', 'sid', 'sub', 'typ'].sort(),
      );

      const me = await get('/auth/me', bearerOf(res)).expect(200);
      expect(me.body.user.email).toBe(body.email.toLowerCase());
    });

    it('refresh: returns a new pair and the old refresh token stops working', async () => {
      const { auth, refreshToken } = await registerAndLogin();
      const next = await post('/auth/refresh')
        .send({ refreshToken })
        .expect(200);
      expect(next.body.refreshToken).not.toBe(refreshToken);
      expect(next.body.user.status).toBe('active');
      await get('/auth/me', bearerOf(next)).expect(200);
      await get('/auth/me', auth).expect(200); // same session, still live

      const again = await post('/auth/refresh')
        .send({ refreshToken })
        .expect(401);
      expect(again.body.error.code).toBe('INVALID_REFRESH_TOKEN');
      await post('/auth/refresh')
        .send({ refreshToken: next.body.refreshToken })
        .expect(200);
    });

    it('refresh: replaying an old refresh token after the grace window signs that device out', async () => {
      const { refreshToken } = await registerAndLogin();
      const next = await post('/auth/refresh')
        .send({ refreshToken })
        .expect(200);
      await prisma.session.updateMany({
        where: { rotatedAt: { not: null } },
        data: { rotatedAt: new Date(Date.now() - 60_000) },
      });
      await post('/auth/refresh').send({ refreshToken }).expect(401); // stolen copy
      await get('/auth/me', bearerOf(next)).expect(401); // whole session revoked
      await post('/auth/refresh')
        .send({ refreshToken: next.body.refreshToken })
        .expect(401);
    });

    it('refresh: rejects unknown tokens and suspended accounts', async () => {
      const bad = await post('/auth/refresh')
        .send({ refreshToken: 'x'.repeat(43) })
        .expect(401);
      expect(bad.body.error.code).toBe('INVALID_REFRESH_TOKEN');
      await post('/auth/refresh').send({}).expect(400);

      const { user, refreshToken } = await registerAndLogin();
      await prisma.user.update({
        where: { id: user.id },
        data: { status: 'suspended' },
      });
      const res = await post('/auth/refresh')
        .send({ refreshToken })
        .expect(403);
      expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });

    it('each login is its own device session', async () => {
      const { body, auth } = await registerAndLogin();
      const second = await post('/auth/login')
        .send({ email: body.email, password: PASSWORD })
        .expect(200);
      await get('/auth/me', auth).expect(200);
      await get('/auth/me', bearerOf(second)).expect(200);
    });

    it('gives the same error for an unknown email and a wrong password', async () => {
      const body = student();
      await post('/auth/register').send(body).expect(201);
      const wrong = await post('/auth/login')
        .send({ email: body.email, password: 'wrong-password' })
        .expect(401);
      const unknown = await post('/auth/login')
        .send({ email: 'nobody@example.edu', password: 'wrong-password' })
        .expect(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.error).toEqual({
        code: 'INVALID_CREDENTIALS',
        message: 'Incorrect email or password.',
      });
    });

    it('asks for both fields when one is empty', async () => {
      const res = await post('/auth/login')
        .send({ email: '', password: '' })
        .expect(400);
      expect(res.body.error.message).toBe(
        'Please enter your email and password.',
      );
    });

    it('locks an email after 10 failures, even with the right password', async () => {
      const body = student();
      await post('/auth/register').send(body).expect(201);
      for (let i = 0; i < 10; i++)
        await post('/auth/login')
          .send({ email: body.email, password: `wrong-${i}-password` })
          .expect(401);
      const res = await post('/auth/login')
        .send({ email: body.email, password: PASSWORD })
        .expect(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
    });

    it('suspended: login 403, me still works (status), other routes 403', async () => {
      const { body, user, auth } = await registerAndLogin();
      await prisma.user.update({
        where: { id: user.id },
        data: { status: 'suspended' },
      });
      const login = await post('/auth/login')
        .send({ email: body.email, password: PASSWORD })
        .expect(403);
      expect(login.body.error.code).toBe('ACCOUNT_SUSPENDED');
      const me = await get('/auth/me', auth).expect(200);
      expect(me.body.user.status).toBe('suspended');
      await get('/me/settings', auth).expect(403);
      await post('/auth/logout', auth).expect(204);
    });

    it('logout with the access token ends the session (and its refresh token)', async () => {
      const { auth, refreshToken } = await registerAndLogin();
      await post('/auth/logout', auth).expect(204);
      await get('/auth/me', auth).expect(401);
      await post('/auth/refresh').send({ refreshToken }).expect(401);
      await post('/auth/logout').expect(204); // idempotent, no token needed
    });

    it('logout with only the refresh token works after the access token expired', async () => {
      const { auth, refreshToken } = await registerAndLogin();
      await post('/auth/logout')
        .set('Authorization', 'Bearer expired.or.garbage')
        .send({ refreshToken })
        .expect(204);
      await get('/auth/me', auth).expect(401);
    });
  });

  // ───────────── Password reset / change ─────────────

  describe('password reset and change', () => {
    const tokenFrom = (m: MailMessage) =>
      /reset-password\?token=([A-Za-z0-9_-]+)/.exec(m.text)![1];

    it('responds the same for unknown emails and sends nothing', async () => {
      const res = await post('/auth/forgot-password')
        .send({ email: 'ghost@example.edu' })
        .expect(200);
      expect(res.body).toEqual({ ok: true });
      expect(sent).toHaveLength(0);
    });

    it('full reset flow: email → new password → old sessions gone → token single-use', async () => {
      const { body, auth } = await registerAndLogin();
      const asked = await post('/auth/forgot-password')
        .send({ email: body.email })
        .expect(200);
      expect(asked.body).toEqual({ ok: true }); // the link is only ever emailed
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe(body.email.toLowerCase());
      expect(sent[0].text).toContain(`${ORIGIN}/reset-password?token=`);
      const token = tokenFrom(sent[0]);

      // stored hashed, never raw
      expect(
        await prisma.passwordResetToken.count({ where: { tokenHash: token } }),
      ).toBe(0);

      await post('/auth/reset-password')
        .send({ token, password: 'brand-new-pass-1' })
        .expect(200);
      expect(sent[1].subject).toMatch(/password was changed/);

      await get('/auth/me', auth).expect(401);
      await post('/auth/login')
        .send({ email: body.email, password: PASSWORD })
        .expect(401);
      await post('/auth/login')
        .send({ email: body.email, password: 'brand-new-pass-1' })
        .expect(200);

      const reuse = await post('/auth/reset-password')
        .send({ token, password: 'another-pass-22' })
        .expect(400);
      expect(reuse.body.error.code).toBe('INVALID_TOKEN');
    });

    it('links to the site the request came from, and ignores sites not on the allow-list', async () => {
      const other = 'https://allowed.example'; // CORS_ORIGINS in global-setup.ts
      for (const [origin, expected] of [
        [other, other],
        ['https://evil.example', ORIGIN],
      ]) {
        sent.length = 0;
        const { body } = await registerAndLogin();
        await post('/auth/forgot-password')
          .set('Origin', origin)
          .send({ email: body.email })
          .expect(200);
        expect(sent[0].text).toContain(`${expected}/reset-password?token=`);
        expect(sent[0].text).not.toContain('evil.example');
      }
    });

    it('rejects expired and forged tokens', async () => {
      const { body } = await registerAndLogin();
      await post('/auth/forgot-password')
        .send({ email: body.email })
        .expect(200);
      const token = tokenFrom(sent[0]);
      await prisma.passwordResetToken.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await post('/auth/reset-password')
        .send({ token, password: 'brand-new-pass-1' })
        .expect(400);
      await post('/auth/reset-password')
        .send({ token: 'x'.repeat(43), password: 'brand-new-pass-1' })
        .expect(400);
    });

    it('sends at most one reset email per minute per account', async () => {
      const { body } = await registerAndLogin();
      await post('/auth/forgot-password')
        .send({ email: body.email })
        .expect(200);
      await post('/auth/forgot-password')
        .send({ email: body.email })
        .expect(200);
      expect(sent).toHaveLength(1);
    });

    it('change password: checks the current one, keeps this device, signs out others', async () => {
      const { body, auth } = await registerAndLogin();
      const other = bearerOf(
        await post('/auth/login').send({
          email: body.email,
          password: PASSWORD,
        }),
      );

      const wrong = await post('/auth/change-password', auth)
        .send({
          currentPassword: 'nope-nope-nope',
          newPassword: 'brand-new-pass-1',
        })
        .expect(400);
      expect(wrong.body.error.fields).toEqual({
        currentPassword: 'Your current password is incorrect.',
      });

      await post('/auth/change-password', auth)
        .send({ currentPassword: PASSWORD, newPassword: 'brand-new-pass-1' })
        .expect(200);
      await get('/auth/me', auth).expect(200);
      await get('/auth/me', other).expect(401);
    });
  });

  // ───────────── Profile and settings ─────────────

  describe('profile and settings', () => {
    it('PATCH /me updates the profile but never email/role/plan', async () => {
      const { auth } = await registerAndLogin();
      const res = await send('patch', '/me', auth)
        .send({
          name: 'Sarah Jenkins',
          studyYear: '3',
          institution: 'Monash University',
        })
        .expect(200);
      expect(res.body.user).toMatchObject({
        name: 'Sarah Jenkins',
        studyYear: '3',
        institution: 'Monash University',
      });
      await send('patch', '/me', auth).send({ role: 'admin' }).expect(400);
      await send('patch', '/me', auth).send({ email: 'x@y.z' }).expect(400);
      const bad = await send('patch', '/me', auth)
        .send({ institution: 'Hogwarts' })
        .expect(400);
      expect(bad.body.error.message).toBe(
        'Please select an institution from the list.',
      );
      await send('patch', '/me', auth).send({ name: '   ' }).expect(400);
    });

    it('GET /me/settings returns defaults, PUT replaces and validates', async () => {
      const { auth } = await registerAndLogin();
      const defaults = await get('/me/settings', auth).expect(200);
      expect(defaults.body).toEqual({
        defaultMode: 'coach',
        coachGuidance: true,
        dailyGoal: 2,
        practiceReminders: true,
        feedbackReady: true,
        newCases: true,
        weeklySummary: false,
        reducedMotion: false,
        studyGoal: '',
        learningObjectives: [],
        focusRegions: [],
        examDate: '',
      });

      const next = {
        ...defaults.body,
        defaultMode: 'exam',
        dailyGoal: 3,
        focusRegions: ['Elbow', 'Wrist'],
        learningObjectives: [
          'Report systematically using AABCS',
          ' Report systematically using AABCS ',
        ],
        examDate: '2027-03-01',
      };
      const saved = await send('put', '/me/settings', auth)
        .send(next)
        .expect(200);
      expect(saved.body).toMatchObject({
        defaultMode: 'exam',
        dailyGoal: 3,
        focusRegions: ['Elbow', 'Wrist'],
        learningObjectives: ['Report systematically using AABCS'],
        examDate: '2027-03-01',
      });

      await send('put', '/me/settings', auth)
        .send({ ...next, dailyGoal: 5 })
        .expect(400);
      await send('put', '/me/settings', auth)
        .send({ ...next, focusRegions: ['Brain'] })
        .expect(400);
      await send('put', '/me/settings', auth)
        .send({ ...next, examDate: '2027-02-30' })
        .expect(400);
      const { examDate: _drop, ...partial } = next;
      void _drop;
      await send('put', '/me/settings', auth).send(partial).expect(400);
    });

    it('requires a session', async () => {
      await get('/me/settings').expect(401);
    });
  });
});
