import { hashToken, REUSE_GRACE_MS, SessionService } from './session.service';

const DAY = 86_400_000;
const config = {
  get: (k: string) => ({ SESSION_TTL_DAYS: 30, SESSION_IDLE_DAYS: 14 })[k],
} as never;

function makePrisma(
  session: unknown,
  opts: { byPrev?: unknown; updated?: number } = {},
) {
  return {
    session: {
      findUnique: jest.fn(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(
          'prevTokenHash' in where ? (opts.byPrev ?? null) : session,
        ),
      ),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({ id: 's1' }),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: opts.updated ?? 1 }),
    },
    user: { update: jest.fn().mockResolvedValue({}) },
  };
}

const row = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  userId: 'u1',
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
  it('stores only the sha256 hash of a 256-bit refresh token', async () => {
    const prisma = makePrisma(null);
    const svc = new SessionService(prisma as never, config);
    const { refreshToken, sessionId } = await svc.create('u1', {
      userAgent: 'x'.repeat(500),
    });
    const data = prisma.session.create.mock.calls[0][0].data;
    expect(sessionId).toBe('s1');
    expect(Buffer.from(refreshToken, 'base64url')).toHaveLength(32);
    expect(data.tokenHash).toBe(hashToken(refreshToken));
    expect(data.tokenHash).not.toContain(refreshToken);
    expect(data.userAgent).toHaveLength(255);
  });

  describe('rotate (refresh)', () => {
    it('issues a new refresh token and remembers the old hash', async () => {
      const prisma = makePrisma(row());
      const svc = new SessionService(prisma as never, config);
      const grant = await svc.rotate('old-token');
      expect(grant).toMatchObject({ sessionId: 's1', userId: 'u1' });
      expect(grant!.refreshToken).not.toBe('old-token');
      const update = prisma.session.updateMany.mock.calls[0][0];
      expect(update.where).toMatchObject({
        id: 's1',
        tokenHash: hashToken('old-token'),
      });
      expect(update.data).toMatchObject({
        tokenHash: hashToken(grant!.refreshToken),
        prevTokenHash: hashToken('old-token'),
      });
    });

    it.each([
      ['revoked', row({ revokedAt: new Date() })],
      ['expired', row({ expiresAt: new Date(Date.now() - 1) })],
      ['idle too long', row({ lastUsedAt: new Date(Date.now() - 15 * DAY) })],
    ])('rejects a %s session', async (_label, session) => {
      const svc = new SessionService(makePrisma(session) as never, config);
      await expect(svc.rotate('tok')).resolves.toBeNull();
    });

    it('loses a concurrent refresh race without revoking', async () => {
      const prisma = makePrisma(row(), { updated: 0 });
      const svc = new SessionService(prisma as never, config);
      await expect(svc.rotate('tok')).resolves.toBeNull();
    });

    it('revokes the session when an old refresh token is replayed', async () => {
      const prisma = makePrisma(null, {
        byPrev: {
          id: 's1',
          userId: 'u1',
          revokedAt: null,
          rotatedAt: new Date(Date.now() - REUSE_GRACE_MS - 1000),
        },
      });
      const svc = new SessionService(prisma as never, config);
      await expect(svc.rotate('stolen')).resolves.toBeNull();
      expect(prisma.session.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 's1', revokedAt: null },
          data: { revokedAt: expect.any(Date) },
        }),
      );
    });

    it('tolerates a replay within the grace window (two tabs refreshing)', async () => {
      const prisma = makePrisma(null, {
        byPrev: {
          id: 's1',
          userId: 'u1',
          revokedAt: null,
          rotatedAt: new Date(),
        },
      });
      const svc = new SessionService(prisma as never, config);
      await expect(svc.rotate('old')).resolves.toBeNull();
      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('ignores absurdly long tokens without hitting the database', async () => {
      const prisma = makePrisma(row());
      const svc = new SessionService(prisma as never, config);
      await expect(svc.rotate('x'.repeat(500))).resolves.toBeNull();
      expect(prisma.session.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('resolve (access token check)', () => {
    it('returns the current role and status for a live session', async () => {
      const svc = new SessionService(makePrisma(row()) as never, config);
      await expect(svc.resolve('s1', 'u1')).resolves.toEqual({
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
    ])('rejects a %s session', async (_label, session) => {
      const svc = new SessionService(makePrisma(session) as never, config);
      await expect(svc.resolve('s1', 'u1')).resolves.toBeNull();
    });

    it('rejects a token whose user does not own the session', async () => {
      const svc = new SessionService(makePrisma(row()) as never, config);
      await expect(svc.resolve('s1', 'someone-else')).resolves.toBeNull();
    });

    it('throttles lastActiveAt writes', async () => {
      const fresh = makePrisma(row());
      await new SessionService(fresh as never, config).resolve('s1', 'u1');
      expect(fresh.user.update).not.toHaveBeenCalled();

      const stale = makePrisma(
        row({
          user: {
            id: 'u1',
            role: 'student',
            status: 'active',
            lastActiveAt: null,
          },
        }),
      );
      await new SessionService(stale as never, config).resolve('s1', 'u1');
      expect(stale.user.update).toHaveBeenCalledTimes(1);
    });
  });
});
