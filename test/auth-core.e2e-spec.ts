import { Body, Controller, Get, Post } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Throttle } from '@nestjs/throttler';
import type { UserRole } from '@prisma/client';
import { IsEmail, IsString, MinLength } from 'class-validator';
import Redis from 'ioredis';
import request from 'supertest';
import { REDIS } from '../src/common/redis/redis.module';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import {
  AllowSuspended,
  CurrentAuth,
  Roles,
} from '../src/modules/auth/decorators/auth.decorators';
import type { AuthContext } from '../src/modules/auth/auth.types';
import { SessionService } from '../src/modules/auth/session.service';
import { TokenService } from '../src/modules/auth/token.service';
import { PrismaService } from '../src/prisma/prisma.service';

class EchoDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
}

/** Test-only routes exercising the global guards. Not part of the application. */
@Controller('__test')
class ProbeController {
  @Get('me') me(@CurrentAuth() auth: AuthContext) {
    return auth;
  }
  @Roles('admin') @Get('admin') admin() {
    return { ok: true };
  }
  @Roles('super_admin') @Get('super') superOnly() {
    return { ok: true };
  }
  @AllowSuspended() @Post('logout') logout() {
    return { ok: true };
  }
  @Post('echo') echo(@Body() dto: EchoDto) {
    return dto;
  }
  @Throttle({ default: { limit: 2, ttl: 60_000 } }) @Get('limited') limited() {
    return { ok: true };
  }
}

const ORIGIN = 'http://localhost:3000';

describe('Auth core (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let sessions: SessionService;
  let tokens: TokenService;
  const http = () => request(app.getHttpServer());

  /** Creates a user with a live session and returns its `Authorization` header value. */
  async function login(
    role: UserRole,
    email = `${role}-${Date.now()}-${Math.random()}@test.local`,
  ) {
    const user = await prisma.user.create({
      data: { email, name: role, role },
    });
    const { sessionId } = await sessions.create(user.id);
    const accessToken = await tokens.sign(user.id, sessionId);
    return { user, sessionId, bearer: `Bearer ${accessToken}` };
  }

  /** Signs a token with chosen options (to test expiry / forgery). */
  const craft = (
    claims: object,
    opts: { secret?: string; expiresIn?: number } = {},
  ) =>
    new JwtService().sign(claims, {
      secret: opts.secret ?? process.env.JWT_ACCESS_SECRET,
      algorithm: 'HS256',
      expiresIn: opts.expiresIn ?? 900,
      issuer: new URL(process.env.APP_URL!).origin,
      audience: 'wxr-api',
    });

  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
    process.env.APP_ENV = 'test';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: false,
      rawBody: true,
    });
    configureApp(app);
    // One port for the whole suite: a new port per request can hit another suite running in parallel.
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    sessions = app.get(SessionService);
    tokens = app.get(TokenService);
    await app.get<Redis>(REDIS).flushdb(); // only DB 15
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await prisma.session.deleteMany();
    await prisma.user.deleteMany();
    await app.close();
  });

  it('GET /api/health reports dependencies', async () => {
    const res = await http().get('/api/health').expect(200);
    expect(res.body).toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up' },
    });
  });

  it('sets security headers and hides the framework', async () => {
    const res = await http().get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('requires an access token by default (401 UNAUTHENTICATED)', async () => {
    const res = await http().get('/api/__test/me').expect(401);
    expect(res.body).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Please log in to continue.' },
    });
  });

  it('rejects garbage, forged and wrong-type tokens', async () => {
    const { user, sessionId } = await login('student');
    for (const token of [
      'garbage',
      craft(
        { sub: user.id, sid: sessionId, typ: 'access' },
        { secret: 'x'.repeat(40) },
      ),
      craft({ sub: user.id, sid: sessionId, typ: 'refresh' }),
    ]) {
      const res = await http()
        .get('/api/__test/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('an expired access token gets 401 TOKEN_EXPIRED', async () => {
    const { user, sessionId } = await login('student');
    const expired = craft(
      { sub: user.id, sid: sessionId, typ: 'access' },
      { expiresIn: -10 },
    );
    const res = await http()
      .get('/api/__test/me')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('derives identity from the token’s session only', async () => {
    const { user, bearer } = await login('student');
    const res = await http()
      .get('/api/__test/me')
      .set('Authorization', bearer)
      .expect(200);
    expect(res.body).toMatchObject({
      userId: user.id,
      role: 'student',
      status: 'active',
    });
  });

  it('enforces roles: student 403, admin 200, super_admin everywhere', async () => {
    const student = await login('student');
    const admin = await login('admin');
    const superAdmin = await login('super_admin');
    const get = (path: string, bearer: string) =>
      http().get(path).set('Authorization', bearer);
    await get('/api/__test/admin', student.bearer).expect(403);
    await get('/api/__test/admin', admin.bearer).expect(200);
    await get('/api/__test/super', admin.bearer).expect(403);
    await get('/api/__test/super', superAdmin.bearer).expect(200);
    await get('/api/__test/admin', superAdmin.bearer).expect(200);
  });

  it('role changes apply to existing tokens immediately', async () => {
    const { user, bearer } = await login('admin');
    await http()
      .get('/api/__test/admin')
      .set('Authorization', bearer)
      .expect(200);
    await prisma.user.update({
      where: { id: user.id },
      data: { role: 'student' },
    });
    await http()
      .get('/api/__test/admin')
      .set('Authorization', bearer)
      .expect(403);
  });

  it('blocks a suspended user on the very next request, except logout', async () => {
    const { user, bearer } = await login('student');
    await http().get('/api/__test/me').set('Authorization', bearer).expect(200);
    await prisma.user.update({
      where: { id: user.id },
      data: { status: 'suspended' },
    });
    const res = await http()
      .get('/api/__test/me')
      .set('Authorization', bearer)
      .expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    await http()
      .post('/api/__test/logout')
      .set('Authorization', bearer)
      .expect(201);
  });

  it('access tokens of revoked sessions stop working immediately', async () => {
    const { user, bearer } = await login('student');
    await sessions.revokeAllForUser(user.id);
    await http().get('/api/__test/me').set('Authorization', bearer).expect(401);
  });

  it('cookies no longer authenticate anything', async () => {
    const { bearer } = await login('student');
    await http()
      .get('/api/__test/me')
      .set('Cookie', `wxr_sid=${bearer.slice(7)}`)
      .expect(401);
  });

  it('CORS: allowed origins may send Authorization; no credentials mode', async () => {
    const pre = await http()
      .options('/api/__test/me')
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'authorization');
    expect(pre.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(String(pre.headers['access-control-allow-headers'])).toMatch(
      /Authorization/i,
    );
    expect(pre.headers['access-control-allow-credentials']).toBeUndefined();
    const evil = await http()
      .get('/api/health')
      .set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('validation: rejects unknown fields and reports field errors', async () => {
    const { bearer } = await login('student');
    const send = (body: object) =>
      http().post('/api/__test/echo').set('Authorization', bearer).send(body);

    const extra = await send({
      email: 'a@b.co',
      password: 'longenough',
      role: 'admin',
    }).expect(400);
    expect(extra.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      fields: { role: expect.any(String) },
    });

    const bad = await send({ email: 'nope', password: 'short' }).expect(400);
    expect(Object.keys(bad.body.error.fields)).toContain('email');
  });

  it('rate limits with the shared Redis store (429 RATE_LIMITED)', async () => {
    const { bearer } = await login('student');
    const hit = () =>
      http().get('/api/__test/limited').set('Authorization', bearer);
    await hit().expect(200);
    await hit().expect(200);
    const res = await hit().expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});
