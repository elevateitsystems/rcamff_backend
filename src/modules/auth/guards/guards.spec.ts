import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { AppException } from '../../../common/errors/app.exception';
import {
  ALLOW_SUSPENDED,
  IS_PUBLIC,
  OPTIONAL_AUTH,
  ROLES,
} from '../decorators/auth.decorators';
import type { AuthContext } from '../auth.types';
import { SessionService } from '../session.service';
import { TokenService } from '../token.service';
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
  const tokens = { verify: jest.fn() } as unknown as jest.Mocked<TokenService>;
  const bearer = (t = 'jwt') => ({ headers: { authorization: `Bearer ${t}` } });
  const validClaims = { claims: { sub: 'u1', sid: 's1', typ: 'access' } };
  const guardWith = (meta: Record<string, unknown> = {}) =>
    new SessionAuthGuard(reflectorWith(meta), tokens, sessions);
  beforeEach(() => jest.resetAllMocks());

  it('lets @Public routes through without checking tokens', async () => {
    await expect(
      guardWith({ [IS_PUBLIC]: true }).canActivate(ctx({})),
    ).resolves.toBe(true);
    expect(tokens.verify).not.toHaveBeenCalled();
  });

  it.each([
    ['no Authorization header', { headers: {} }],
    ['a non-Bearer header', { headers: { authorization: 'Basic abc' } }],
  ])('rejects %s (401)', async (_label, req) => {
    await expectCode(guardWith().canActivate(ctx(req)), 401, 'UNAUTHENTICATED');
  });

  it('rejects a forged or malformed token (401)', async () => {
    tokens.verify.mockResolvedValue(null);
    await expectCode(
      guardWith().canActivate(ctx(bearer())),
      401,
      'UNAUTHENTICATED',
    );
    expect(sessions.resolve).not.toHaveBeenCalled();
  });

  it('tells the client to refresh an expired token (401 TOKEN_EXPIRED)', async () => {
    tokens.verify.mockResolvedValue({ expired: true });
    await expectCode(
      guardWith().canActivate(ctx(bearer())),
      401,
      'TOKEN_EXPIRED',
    );
  });

  it('rejects a valid token whose session was revoked (401)', async () => {
    tokens.verify.mockResolvedValue(validClaims as never);
    sessions.resolve.mockResolvedValue(null);
    await expectCode(
      guardWith().canActivate(ctx(bearer())),
      401,
      'UNAUTHENTICATED',
    );
    expect(sessions.resolve).toHaveBeenCalledWith('s1', 'u1');
  });

  it('blocks suspended accounts (403 ACCOUNT_SUSPENDED)', async () => {
    tokens.verify.mockResolvedValue(validClaims as never);
    sessions.resolve.mockResolvedValue(auth({ status: 'suspended' }));
    await expectCode(
      guardWith().canActivate(ctx(bearer())),
      403,
      'ACCOUNT_SUSPENDED',
    );
  });

  it('allows suspended accounts on @AllowSuspended routes', async () => {
    tokens.verify.mockResolvedValue(validClaims as never);
    sessions.resolve.mockResolvedValue(auth({ status: 'suspended' }));
    await expect(
      guardWith({ [ALLOW_SUSPENDED]: true }).canActivate(ctx(bearer())),
    ).resolves.toBe(true);
  });

  it('attaches req.auth for a valid token', async () => {
    tokens.verify.mockResolvedValue(validClaims as never);
    sessions.resolve.mockResolvedValue(auth());
    const req: Record<string, unknown> = bearer();
    await expect(guardWith().canActivate(ctx(req))).resolves.toBe(true);
    expect(req.auth).toEqual(auth());
  });

  it('@OptionalAuth routes pass without a token, or with an expired one', async () => {
    tokens.verify.mockResolvedValue({ expired: true });
    const req: Record<string, unknown> = bearer();
    const guard = guardWith({ [OPTIONAL_AUTH]: true });
    await expect(guard.canActivate(ctx({ headers: {} }))).resolves.toBe(true);
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(req.auth).toBeUndefined();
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

  it('forbids students on admin routes (403)', async () => {
    await expectCode(
      () => guardFor(['admin']).canActivate(reqAs('student')),
      403,
      'FORBIDDEN',
    );
  });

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
