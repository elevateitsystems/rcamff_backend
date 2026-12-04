import { Body, Controller, Get, Post } from '@nestjs/common';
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
const COOKIE = 'wxr_sid'; // non-secure name in development/test

describe('Auth core (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let sessions: SessionService;
  const http = () => request(app.getHttpServer());

  async function login(
    role: UserRole,
    email = `${role}-${Date.now()}-${Math.random()}@test.local`,
  ) {
    const user = await prisma.user.create({
      data: { email, name: role, role },
    });
    const { token } = await sessions.create(user.id);
    return { user, cookie: `${COOKIE}=${token}` };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
    process.env.APP_ENV = 'test';
    process.env.COOKIE_SECURE = 'false';
    process.env.REDIS_DB = '15'; // isolated from development data
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: false,
      rawBody: true,
    });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    sessions = app.get(SessionService);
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

  it('requires a session by default (401 UNAUTHENTICATED)', async () => {
    const res = await http().get('/api/__test/me').expect(401);
    expect(res.body).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Please log in to continue.' },
    });
  });

  it('rejects a forged token and clears the cookie', async () => {
    const res = await http()
      .get('/api/__test/me')
      .set('Cookie', `${COOKIE}=forged-token`)
      .expect(401);
    expect(String(res.headers['set-cookie'])).toContain(`${COOKIE}=;`);
  });

  it('derives identity from the session only', async () => {
    const { user, cookie } = await login('student');
    const res = await http()
      .get('/api/__test/me')
      .set('Cookie', cookie)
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
    await http()
      .get('/api/__test/admin')
      .set('Cookie', student.cookie)
      .expect(403);
    await http()
      .get('/api/__test/admin')
      .set('Cookie', admin.cookie)
      .expect(200);
    await http()
      .get('/api/__test/super')
      .set('Cookie', admin.cookie)
      .expect(403);
    await http()
      .get('/api/__test/super')
      .set('Cookie', superAdmin.cookie)
      .expect(200);
    await http()
      .get('/api/__test/admin')
      .set('Cookie', superAdmin.cookie)
      .expect(200);
  });

  it('blocks a suspended user on the very next request, except logout', async () => {
    const { user, cookie } = await login('student');
    await http().get('/api/__test/me').set('Cookie', cookie).expect(200);
    await prisma.user.update({
      where: { id: user.id },
      data: { status: 'suspended' },
    });
    const res = await http()
      .get('/api/__test/me')
      .set('Cookie', cookie)
      .expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    await http()
      .post('/api/__test/logout')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .expect(201);
  });

  it('revoked sessions stop working immediately', async () => {
    const { user, cookie } = await login('student');
    await sessions.revokeAllForUser(user.id);
    await http().get('/api/__test/me').set('Cookie', cookie).expect(401);
  });

  it('CSRF: blocks cookie-bearing writes from unknown origins', async () => {
    const { cookie } = await login('student');
    const body = { email: 'a@b.co', password: 'longenough' };
    const evil = await http()
      .post('/api/__test/echo')
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example')
      .send(body)
      .expect(403);
    expect(evil.body.error.code).toBe('FORBIDDEN');
    await http()
      .post('/api/__test/echo')
      .set('Cookie', cookie)
      .send(body)
      .expect(403); // no Origin/Referer at all
    await http()
      .post('/api/__test/echo')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .send(body)
      .expect(201);
  });

  it('CORS: only allowed origins get credentials', async () => {
    const ok = await http().get('/api/health').set('Origin', ORIGIN);
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const evil = await http()
      .get('/api/health')
      .set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('validation: rejects unknown fields and reports field errors', async () => {
    const { cookie } = await login('student');
    const send = (body: object) =>
      http()
        .post('/api/__test/echo')
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .send(body);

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
    const { cookie } = await login('student');
    await http().get('/api/__test/limited').set('Cookie', cookie).expect(200);
    await http().get('/api/__test/limited').set('Cookie', cookie).expect(200);
    const res = await http()
      .get('/api/__test/limited')
      .set('Cookie', cookie)
      .expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});
