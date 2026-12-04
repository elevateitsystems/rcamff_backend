import { hashToken, SessionService } from './session.service';

const DAY = 86_400_000;
const config = {
  get: (k: string) => ({ SESSION_TTL_DAYS: 30, SESSION_IDLE_DAYS: 14 })[k],
} as never;

function makePrisma(session: unknown) {
  return {
    session: {
      findUnique: jest.fn().mockResolvedValue(session),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    user: { update: jest.fn().mockResolvedValue({}) },
  };
}

const row = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  expiresAt: new Date(Date.now() + DAY),
  revokedAt: null,
  lastUsedAt: new Date(),
  user: {
    id: 'u1',
    role: 'student',
    status: 'active',
    lastActiveAt: new Date(),
  },
  ...over,
});

describe('SessionService', () => {
  it('stores only the sha256 hash of a 256-bit token', async () => {
    const prisma = makePrisma(null);
    const svc = new SessionService(prisma as never, config);
    const { token } = await svc.create('u1', { userAgent: 'x'.repeat(500) });
    const data = prisma.session.create.mock.calls[0][0].data;
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(data.tokenHash).toBe(hashToken(token));
    expect(data.tokenHash).not.toContain(token);
    expect(data.userAgent).toHaveLength(255);
  });

  it('resolves a valid session to an auth context', async () => {
    const svc = new SessionService(makePrisma(row()) as never, config);
    await expect(svc.resolve('tok')).resolves.toEqual({
      userId: 'u1',
      sessionId: 's1',
      role: 'student',
      status: 'active',
    });
  });

  it.each([
    ['unknown', null],
    ['revoked', row({ revokedAt: new Date() })],
    ['expired', row({ expiresAt: new Date(Date.now() - 1) })],
    ['idle too long', row({ lastUsedAt: new Date(Date.now() - 15 * DAY) })],
  ])('rejects a %s session', async (_label, session) => {
    const svc = new SessionService(makePrisma(session) as never, config);
    await expect(svc.resolve('tok')).resolves.toBeNull();
  });

  it('ignores absurdly long tokens without hitting the database', async () => {
    const prisma = makePrisma(row());
    const svc = new SessionService(prisma as never, config);
    await expect(svc.resolve('x'.repeat(500))).resolves.toBeNull();
    expect(prisma.session.findUnique).not.toHaveBeenCalled();
  });

  it('throttles activity writes', async () => {
    const fresh = makePrisma(row());
    await new SessionService(fresh as never, config).resolve('tok');
    expect(fresh.session.update).not.toHaveBeenCalled();
    expect(fresh.user.update).not.toHaveBeenCalled();

    const stale = makePrisma(
      row({
        lastUsedAt: new Date(Date.now() - 10 * 60_000),
        user: {
          id: 'u1',
          role: 'student',
          status: 'active',
          lastActiveAt: null,
        },
      }),
    );
    await new SessionService(stale as never, config).resolve('tok');
    expect(stale.session.update).toHaveBeenCalledTimes(1);
    expect(stale.user.update).toHaveBeenCalledTimes(1);
  });
});
