import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import type { AppConfig } from '../../config/app-config';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from './auth.types';

const DAY_MS = 86_400_000;
const TOUCH_SESSION_EVERY_MS = 5 * 60_000; // write lastUsedAt at most every 5 min
const TOUCH_USER_EVERY_MS = 60 * 60_000; // write users.lastActiveAt at most hourly
const MAX_SESSIONS_PER_USER = 10;

export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

export interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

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

  /** Creates a session and returns the raw token (only ever sent in the cookie). */
  async create(
    userId: string,
    meta: SessionMeta = {},
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url'); // 256 bits
    const expiresAt = new Date(Date.now() + this.ttlMs);
    await this.prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt,
        userAgent: meta.userAgent?.slice(0, 255),
        ip: meta.ip?.slice(0, 64),
      },
    });
    await this.enforceLimit(userId);
    return { token, expiresAt };
  }

  /** Resolves a cookie token to an auth context, or null when invalid / expired / revoked. */
  async resolve(token: string): Promise<AuthContext | null> {
    if (!token || token.length > 128) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        lastUsedAt: true,
        user: {
          select: { id: true, role: true, status: true, lastActiveAt: true },
        },
      },
    });
    const now = Date.now();
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now ||
      session.lastUsedAt.getTime() + this.idleMs <= now
    ) {
      return null;
    }

    // Activity bookkeeping: throttled and off the request's critical path.
    if (now - session.lastUsedAt.getTime() > TOUCH_SESSION_EVERY_MS) {
      void this.prisma.session
        .update({
          where: { id: session.id },
          data: { lastUsedAt: new Date(now) },
        })
        .catch((e) => this.logger.warn(`session touch failed: ${e.message}`));
    }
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
