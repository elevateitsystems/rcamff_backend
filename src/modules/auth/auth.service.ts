import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import Redis from 'ioredis';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { REDIS } from '../../common/redis/redis.module';
import type { AppConfig } from '../../config/app-config';
import { MailService } from '../../mail/mail.service';
import {
  accountSetupEmail,
  passwordChangedEmail,
  passwordResetEmail,
} from '../../mail/templates/auth.templates';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthContext } from './auth.types';
import type {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import { LoginLimiter } from './login-limiter.service';
import { PasswordService } from './password.service';
import { checkSignupProfile } from './profile-rules';
import {
  hashToken,
  RefreshGrant,
  SessionMeta,
  SessionService,
} from './session.service';
import { SessionUser, sessionUserSelect, toSessionUser } from './session-user';
import { TokenService } from './token.service';
import { newReferralCode } from '../referrals/referrals.service';

const RESET_TOKEN_MINUTES = 60;
/** One reset email per account per minute, whatever the IP. */
const RESET_EMAIL_COOLDOWN_S = 60;
/** Set-your-password link for admin accounts created by a super admin. */
const SETUP_TOKEN_HOURS = 72;

/** Body of login and refresh responses (see AuthTokensResponse in dto/auth.dto.ts). */
export interface AuthTokens {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: number;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  user: SessionUser;
}

const isUniqueViolation = (e: unknown, field: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError &&
  e.code === 'P2002' &&
  String(e.meta?.target ?? '').includes(field);

/** Returned by forgot-password in local development only. */
export interface DevResetToken {
  resetToken: string;
  resetUrl: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly appName: string;
  private readonly clientUrl: string;
  private readonly exposeResetLinks: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    private readonly limiter: LoginLimiter,
    private readonly mail: MailService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.appName = config.get('APP_NAME', { infer: true });
    this.exposeResetLinks = config.get('exposeResetLinks', { infer: true });
    this.clientUrl = new URL(
      config.get('CLIENT_APP_URL', { infer: true }),
    ).origin;
  }

  // ───────────────────────────── Register (A1) ─────────────────────────────

  async register(dto: RegisterDto): Promise<SessionUser> {
    if (dto.confirmPassword !== dto.password)
      throw AppException.badRequest('Passwords do not match.', {
        confirmPassword: 'Passwords do not match.',
      });
    // Only student sign-up is open for now (educator / professional rules stay in profile-rules).
    const accountType = 'student' as const;
    const profile = checkSignupProfile(accountType, dto);
    if (!profile.ok)
      throw AppException.badRequest(profile.message, profile.fields);

    if (
      await this.prisma.user.findUnique({
        where: { email: dto.email },
        select: { id: true },
      })
    )
      throw this.emailTaken();

    let referredById: string | null = null;
    if (dto.referralCode) {
      const referrer = await this.prisma.user.findUnique({
        where: { referralCode: dto.referralCode.toUpperCase() },
        select: { id: true, status: true, role: true },
      });
      if (!referrer || referrer.status !== 'active')
        throw AppException.badRequest('That referral code is not valid.', {
          referralCode: 'That referral code is not valid.',
        });
      referredById = referrer.id;
    }

    const passwordHash = await this.passwords.hash(dto.password);
    const now = new Date();

    // Retry only if the random referral code collides (extremely unlikely).
    for (let attempt = 0; ; attempt++) {
      try {
        const user = await this.prisma.$transaction(async (tx) => {
          const created = await tx.user.create({
            data: {
              email: dto.email,
              name: dto.name,
              passwordHash,
              passwordChangedAt: now,
              role: 'student',
              accountType,
              ...profile.value,
              plan: 'free',
              referralCode: newReferralCode(dto.name),
              referredById,
              acceptedTermsAt: now,
              acceptedDisclaimerAt: now,
              settings: { create: {} },
            },
            select: sessionUserSelect,
          });
          // Study Buddy: the referrer sees this buddy as "joined" (rewards come with a paid pass).
          if (referredById)
            await tx.referral.upsert({
              where: {
                referrerId_email: {
                  referrerId: referredById,
                  email: dto.email,
                },
              },
              create: {
                referrerId: referredById,
                name: dto.name,
                email: dto.email,
                status: 'joined',
                plan: 'free',
                referredUserId: created.id,
                joinedAt: now,
              },
              update: {
                status: 'joined',
                plan: 'free',
                referredUserId: created.id,
                joinedAt: now,
              },
            });
          return created;
        });
        return toSessionUser(user);
      } catch (e) {
        if (isUniqueViolation(e, 'email')) throw this.emailTaken();
        if (isUniqueViolation(e, 'referral') && attempt < 4) continue;
        throw e;
      }
    }
  }

  private emailTaken() {
    return AppException.conflict(
      ErrorCode.EMAIL_TAKEN,
      'An account with this email already exists. Try logging in.',
    );
  }

  // ───────────────────────────── Login / logout (A2, A3) ─────────────────────────────

  async login(
    dto: LoginDto,
    meta: SessionMeta & { ip: string },
  ): Promise<AuthTokens> {
    if (await this.limiter.isBlocked(dto.email, meta.ip))
      throw AppException.rateLimited(
        'Too many failed login attempts. Please try again in 15 minutes.',
      );

    const row = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { ...sessionUserSelect, passwordHash: true },
    });
    // Always one argon2 verification, so unknown emails take as long as wrong passwords.
    if (
      !(await this.passwords.verify(row?.passwordHash, dto.password)) ||
      !row
    ) {
      await this.limiter.recordFailure(dto.email, meta.ip);
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_CREDENTIALS,
        'Incorrect email or password.',
      );
    }
    await this.limiter.reset(dto.email, meta.ip);

    // Only revealed after a correct password.
    if (row.status === 'suspended') throw AppException.suspended();

    // Every login is a new session (one per device), with its own refresh token.
    const grant = await this.sessions.create(row.id, meta);
    await this.prisma.user.update({
      where: { id: row.id },
      data: { lastActiveAt: new Date() },
    });
    const { passwordHash: _omit, ...user } = row;
    void _omit;
    return this.issue(toSessionUser(user), grant);
  }

  /** A8 · Exchanges a refresh token for a new access + refresh token pair (rotation). */
  async refresh(refreshToken: string): Promise<AuthTokens> {
    const grant = await this.sessions.rotate(refreshToken);
    if (!grant) throw this.invalidRefresh();
    const row = await this.prisma.user.findUnique({
      where: { id: grant.userId },
      select: sessionUserSelect,
    });
    if (!row) throw this.invalidRefresh();
    if (row.status === 'suspended') {
      await this.sessions.revoke(grant.sessionId);
      throw AppException.suspended();
    }
    return this.issue(toSessionUser(row), grant);
  }

  /** A3 · Ends the session of the refresh token and/or of the current access token. */
  async logout(refreshToken?: string, auth?: AuthContext): Promise<void> {
    if (auth) await this.sessions.revoke(auth.sessionId);
    if (refreshToken) await this.sessions.revokeByRefreshToken(refreshToken);
  }

  private async issue(
    user: SessionUser,
    grant: RefreshGrant,
  ): Promise<AuthTokens> {
    const accessToken = await this.tokens.sign(user.id, grant.sessionId);
    const ttl = this.tokens.accessTtlSeconds;
    return {
      tokenType: 'Bearer',
      accessToken,
      expiresIn: ttl,
      accessTokenExpiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      refreshToken: grant.refreshToken,
      refreshTokenExpiresAt: grant.expiresAt.toISOString(),
      user,
    };
  }

  private invalidRefresh() {
    return new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.INVALID_REFRESH_TOKEN,
      'Your session has ended. Please log in again.',
    );
  }

  // ───────────────────────────── Me (A4) ─────────────────────────────

  async me(userId: string): Promise<SessionUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: sessionUserSelect,
    });
    if (!user) throw AppException.unauthenticated();
    return toSessionUser(user);
  }

  // ───────────────────────────── Password reset (A5, A6) ─────────────────────────────

  /**
   * Always resolves the same way, whether or not the account exists (no enumeration).
   * LOCAL DEVELOPMENT ONLY: when not in production and the frontend runs on localhost, the raw token
   * and link are returned so the reset flow can be tested without email. Any other server returns null (exposing the token would let
   * anyone reset any account from just its email address).
   */
  async forgotPassword(email: string): Promise<DevResetToken | null> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, passwordHash: true },
    });
    if (!user?.passwordHash) return null; // unknown email or a faculty record without login

    const cooldownKey = `wxr:pwreset:${createHash('sha256').update(email).digest('hex').slice(0, 32)}`;
    const first = await this.redis.set(
      cooldownKey,
      1,
      'EX',
      RESET_EMAIL_COOLDOWN_S,
      'NX',
    );
    if (!first) return null;

    const token = randomBytes(32).toString('base64url');
    await this.prisma.$transaction([
      // Only the newest link works.
      this.prisma.passwordResetToken.deleteMany({
        where: { userId: user.id, usedAt: null },
      }),
      this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + RESET_TOKEN_MINUTES * 60_000),
        },
      }),
    ]);

    const link = `${this.clientUrl}/reset-password?token=${token}`;
    await this.mail.send(
      passwordResetEmail(
        this.appName,
        user.email,
        user.name,
        link,
        RESET_TOKEN_MINUTES,
      ),
    );

    return this.exposeResetLinks ? { resetToken: token, resetUrl: link } : null;
  }

  /**
   * New admin accounts have no password: email a single-use link (A6 reset flow) so the
   * person chooses one themselves. The password is never set or seen by another admin.
   */
  async sendAccountSetup(user: {
    id: string;
    name: string;
    email: string;
  }): Promise<void> {
    const token = randomBytes(32).toString('base64url');
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.deleteMany({
        where: { userId: user.id, usedAt: null },
      }),
      this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + SETUP_TOKEN_HOURS * 3_600_000),
        },
      }),
    ]);
    await this.mail.send(
      accountSetupEmail(
        this.appName,
        user.email,
        user.name,
        `${this.clientUrl}/reset-password?token=${token}`,
        SETUP_TOKEN_HOURS,
      ),
    );
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const invalid = () =>
      new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.INVALID_TOKEN,
        'This reset link is invalid or has expired. Please request a new one.',
      );

    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(dto.token) },
      select: {
        id: true,
        expiresAt: true,
        usedAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (!record || record.usedAt || record.expiresAt <= new Date())
      throw invalid();

    const passwordHash = await this.passwords.hash(dto.password);
    const now = new Date();
    const consumed = await this.prisma.$transaction(async (tx) => {
      // Claim the token atomically: a second concurrent use gets count 0.
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: now },
      });
      if (count !== 1) return false;
      await tx.user.update({
        where: { id: record.user.id },
        data: { passwordHash, passwordChangedAt: now },
      });
      await tx.session.updateMany({
        where: { userId: record.user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.passwordResetToken.deleteMany({
        where: { userId: record.user.id, id: { not: record.id } },
      });
      return true;
    });
    if (!consumed) throw invalid();

    await this.notifyPasswordChanged(record.user);
  }

  // ───────────────────────────── Change password (A7) ─────────────────────────────

  async changePassword(
    auth: AuthContext,
    dto: ChangePasswordDto,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      select: { id: true, name: true, email: true, passwordHash: true },
    });
    if (!user) throw AppException.unauthenticated();

    if (!(await this.passwords.verify(user.passwordHash, dto.currentPassword)))
      throw AppException.badRequest('Your current password is incorrect.', {
        currentPassword: 'Your current password is incorrect.',
      });
    if (dto.newPassword === dto.currentPassword)
      throw AppException.badRequest(
        'Choose a new password that is different from your current one.',
        {
          newPassword:
            'Choose a new password that is different from your current one.',
        },
      );

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await this.passwords.hash(dto.newPassword),
        passwordChangedAt: new Date(),
      },
    });
    // Stay signed in here; sign out everywhere else.
    await this.sessions.revokeAllForUser(user.id, auth.sessionId);
    await this.notifyPasswordChanged(user);
  }

  private async notifyPasswordChanged(user: { name: string; email: string }) {
    try {
      await this.mail.send(
        passwordChangedEmail(
          this.appName,
          user.email,
          user.name,
          `${this.clientUrl}/support`,
        ),
      );
    } catch (e) {
      // The password change itself succeeded; a queue hiccup must not turn it into an error.
      this.logger.warn(
        `password-changed email not queued: ${(e as Error).message}`,
      );
    }
  }
}
