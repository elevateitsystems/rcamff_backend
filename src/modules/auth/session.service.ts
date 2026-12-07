import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import type { AppConfig } from '../../config/app-config';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from './auth.types';

const DAY_MS = 86_400_000;
const TOUCH_USER_EVERY_MS = 60 * 60_000; // write users.lastActiveAt at most hourly
const MAX_SESSIONS_PER_USER = 10;
/**
 * A just-replaced refresh token presented again within this window is treated as a client race
 * (two tabs refreshing at once): the request fails but the session survives. Later reuse means
 * the old token was stolen, so the whole session is revoked.
 */
export const REUSE_GRACE_MS = 30_000;

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

const newRefreshToken = () => randomBytes(32).toString('base64url'); // 256 bits

export interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

export interface RefreshGrant {
  sessionId: string;
  userId: string;
  refreshToken: string;
  expiresAt: Date;
}

/**
 * A session is one sign-in on one device. It stores only the SHA-256 of its current refresh
 * token; access tokens (JWTs) carry the session id, so revoking the session ends them at once.
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);
  private readonly ttlMs: number;
  private readonly idleMs: number;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.ttlMs = config.get('SESSION_TTL_DAYS', { infer: true }) * DAY_MS;
    this.idleMs = config.get('SESSION_IDLE_DAYS', { infer: true }) * DAY_MS;
  }

  /** Starts a session and returns its first refresh token (the raw token is never stored). */
  async create(userId: string, meta: SessionMeta = {}): Promise<RefreshGrant> {
    const refreshToken = newRefreshToken();
    const expiresAt = new Date(Date.now() + this.ttlMs);
    const session = await this.prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(refreshToken),
        expiresAt,
        userAgent: meta.userAgent?.slice(0, 255),
        ip: meta.ip?.slice(0, 64),
      },
      select: { id: true },
    });
    await this.enforceLimit(userId);
    return { sessionId: session.id, userId, refreshToken, expiresAt };
  }

  /**
   * Exchanges a refresh token for a new one (rotation). Returns null when the token is unknown,
   * expired, idle, revoked or already used.
   */
  async rotate(refreshToken: string): Promise<RefreshGrant | null> {
    if (!refreshToken || refreshToken.length > 128) return null;
    const hash = hashToken(refreshToken);
    const now = Date.now();

    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hash },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
        lastUsedAt: true,
      },
    });
    if (!session) {
      await this.detectReuse(hash, now);
      return null;
    }
    if (
      session.revokedAt ||
      session.expiresAt.getTime() <= now ||
      session.lastUsedAt.getTime() + this.idleMs <= now
    )
      return null;

    const next = newRefreshToken();
    // Conditional on the old hash: of two concurrent refreshes only one can win.
    const { count } = await this.prisma.session.updateMany({
      where: { id: session.id, tokenHash: hash, revokedAt: null },
      data: {
        tokenHash: hashToken(next),
        prevTokenHash: hash,
        rotatedAt: new Date(now),
        lastUsedAt: new Date(now),
      },
    });
    if (!count) return null;
    return {
      sessionId: session.id,
      userId: session.userId,
      refreshToken: next,
      expiresAt: session.expiresAt,
    };
  }

  /** A refresh token that was already rotated away is being replayed. */
  private async detectReuse(hash: string, now: number) {
    const replayed = await this.prisma.session.findUnique({
      where: { prevTokenHash: hash },
      select: { id: true, userId: true, rotatedAt: true, revokedAt: true },
    });
    if (!replayed || replayed.revokedAt) return;
    if (
      replayed.rotatedAt &&
      now - replayed.rotatedAt.getTime() < REUSE_GRACE_MS
    )
      return;
    this.logger.warn(
      `Refresh token reuse detected; session ${replayed.id} of user ${replayed.userId} revoked`,
    );
    await this.revoke(replayed.id);
  }

  /**
   * Checks that the session behind an access token is still live and returns the user's
   * current role and status (so suspensions and role changes apply immediately).
   */
  async resolve(
    sessionId: string,
    userId: string,
  ): Promise<AuthContext | null> {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        user: {
          select: { id: true, role: true, status: true, lastActiveAt: true },
        },
      },
    });
    const now = Date.now();
    if (
      !session ||
      session.user.id !== userId ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now
    )
      return null;

    const lastActive = session.user.lastActiveAt?.getTime() ?? 0;
    if (now - lastActive > TOUCH_USER_EVERY_MS) {
      void this.prisma.user
        .update({
          where: { id: session.user.id },
          data: { lastActiveAt: new Date(now) },
        })
        .catch((e) => this.logger.warn(`user touch failed: ${e.message}`));
    }

    return {
      userId: session.user.id,
      sessionId: session.id,
      role: session.user.role,
      status: session.user.status,
    };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Ends the session a refresh token belongs to (current or just-rotated token). */
  async revokeByRefreshToken(refreshToken: string): Promise<void> {
    if (!refreshToken || refreshToken.length > 128) return;
    const hash = hashToken(refreshToken);
    await this.prisma.session.updateMany({
      where: {
        OR: [{ tokenHash: hash }, { prevTokenHash: hash }],
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  /** Logs a user out everywhere (password reset, suspension), optionally keeping the current device. */
  async revokeAllForUser(
    userId: string,
    exceptSessionId?: string,
  ): Promise<void> {
    await this.prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
  }

  /** Deletes sessions that can never be used again. Safe to run on a schedule. */
  async purgeDead(): Promise<number> {
    const { count } = await this.prisma.session.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: new Date() } },
          { revokedAt: { lt: new Date(Date.now() - DAY_MS) } },
          { lastUsedAt: { lt: new Date(Date.now() - this.idleMs) } },
        ],
      },
    });
    return count;
  }

  /** Keeps at most MAX_SESSIONS_PER_USER active sessions; the oldest are revoked. */
  private async enforceLimit(userId: string) {
    const stale = await this.prisma.session.findMany({
      where: { userId, revokedAt: null },
      orderBy: { lastUsedAt: 'desc' },
      skip: MAX_SESSIONS_PER_USER,
      select: { id: true },
    });
    if (stale.length) {
      await this.prisma.session.updateMany({
        where: { id: { in: stale.map((s) => s.id) } },
        data: { revokedAt: new Date() },
      });
    }
  }
}
