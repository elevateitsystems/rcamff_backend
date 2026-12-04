import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { AppException } from '../../../common/errors/app.exception';
import {
  ALLOW_SUSPENDED,
  IS_PUBLIC,
  ROLES,
} from '../decorators/auth.decorators';
import type { AuthContext } from '../auth.types';
import { SessionService } from '../session.service';
import { RolesGuard } from './roles.guard';
import { SessionAuthGuard } from './session-auth.guard';

function ctx(
  req: Record<string, unknown>,
  res: Record<string, unknown> = {},
): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ExecutionContext;
}

function reflectorWith(meta: Record<string, unknown>) {
  const r = new Reflector();
  jest
    .spyOn(r, 'getAllAndOverride')
    .mockImplementation((key: unknown) => meta[key as string]);
  return r;
}

const config = { get: (k: string) => ({ cookieSecure: true })[k] } as never;
const auth = (over: Partial<AuthContext> = {}): AuthContext => ({
  userId: 'u1',
  sessionId: 's1',
  role: 'student',
  status: 'active',
  ...over,
});

async function expectCode(
  p: Promise<unknown> | (() => unknown),
  status: number,
  code: string,
) {
  try {
    await (typeof p === 'function' ? p() : p);
    throw new Error('expected an AppException');
  } catch (e) {
    expect(e).toBeInstanceOf(AppException);
    expect((e as AppException).getStatus()).toBe(status);
    expect((e as AppException).code).toBe(code);
  }
}

describe('SessionAuthGuard', () => {
  const sessions = {
    resolve: jest.fn(),
  } as unknown as jest.Mocked<SessionService>;
  beforeEach(() => jest.resetAllMocks());

  it('lets @Public routes through without touching the session store', async () => {
    const guard = new SessionAuthGuard(
      reflectorWith({ [IS_PUBLIC]: true }),
      sessions,
      config,
    );
    await expect(guard.canActivate(ctx({}))).resolves.toBe(true);
    expect(sessions.resolve).not.toHaveBeenCalled();
  });

  it('rejects a request with no session cookie (401)', async () => {
    const guard = new SessionAuthGuard(reflectorWith({}), sessions, config);
    await expectCode(
      guard.canActivate(ctx({ cookies: {} })),
      401,
      'UNAUTHENTICATED',
    );
  });

  it('rejects an invalid/expired session and clears the cookie (401)', async () => {
    sessions.resolve.mockResolvedValue(null);
    const res = { clearCookie: jest.fn() };
    const guard = new SessionAuthGuard(reflectorWith({}), sessions, config);
    await expectCode(
      guard.canActivate(ctx({ cookies: { '__Host-wxr_sid': 'x' } }, res)),
      401,
      'UNAUTHENTICATED',
    );
    expect(res.clearCookie).toHaveBeenCalledWith(
      '__Host-wxr_sid',
      expect.objectContaining({ httpOnly: true }),
    );
  });

  it('blocks suspended accounts (403 ACCOUNT_SUSPENDED)', async () => {
    sessions.resolve.mockResolvedValue(auth({ status: 'suspended' }));
    const guard = new SessionAuthGuard(reflectorWith({}), sessions, config);
    await expectCode(
      guard.canActivate(ctx({ cookies: { '__Host-wxr_sid': 'x' } })),
      403,
      'ACCOUNT_SUSPENDED',
    );
  });

  it('allows suspended accounts on @AllowSuspended routes', async () => {
    sessions.resolve.mockResolvedValue(auth({ status: 'suspended' }));
    const req: Record<string, unknown> = { cookies: { '__Host-wxr_sid': 'x' } };
    const guard = new SessionAuthGuard(
      reflectorWith({ [ALLOW_SUSPENDED]: true }),
      sessions,
      config,
    );
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
  });

  it('attaches req.auth for a valid session', async () => {
    sessions.resolve.mockResolvedValue(auth());
    const req: Record<string, unknown> = { cookies: { '__Host-wxr_sid': 'x' } };
    const guard = new SessionAuthGuard(reflectorWith({}), sessions, config);
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(req.auth).toEqual(auth());
  });
});

describe('RolesGuard', () => {
  const guardFor = (roles?: UserRole[]) =>
    new RolesGuard(reflectorWith({ [ROLES]: roles }));
  const reqAs = (role: UserRole) => ctx({ auth: auth({ role }) });

  it('allows any authenticated user when no roles are required', () => {
    expect(guardFor().canActivate(reqAs('student'))).toBe(true);
  });

  it.each<UserRole>(['admin', 'super_admin'])(
    'admits %s to admin routes',
    (role) => {
      expect(guardFor(['admin']).canActivate(reqAs(role))).toBe(true);
    },
  );

  it.each<UserRole>(['student', 'educator'])(
    'forbids %s on admin routes (403)',
    async (role) => {
      await expectCode(
        () => guardFor(['admin']).canActivate(reqAs(role)),
        403,
        'FORBIDDEN',
      );
    },
  );

  it('keeps super_admin-only routes closed to admin', async () => {
    await expectCode(
      () => guardFor(['super_admin']).canActivate(reqAs('admin')),
      403,
      'FORBIDDEN',
    );
    expect(guardFor(['super_admin']).canActivate(reqAs('super_admin'))).toBe(
      true,
    );
  });

  it('requires authentication context', async () => {
    await expectCode(
      () => guardFor(['admin']).canActivate(ctx({})),
      401,
      'UNAUTHENTICATED',
    );
  });
});
