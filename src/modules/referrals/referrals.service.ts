import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type Referral } from '@prisma/client';
import { randomInt } from 'crypto';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { AppConfig } from '../../config/app-config';
import { MailService } from '../../mail/mail.service';
import { inviteEmail } from '../../mail/templates/billing.templates';
import { PrismaService } from '../../prisma/prisma.service';
import {
  NEW_STUDENT_REWARD,
  REFERRER_REWARD,
} from '../catalog/pricing.defaults';
import type {
  InviteBuddyDto,
  ReferralsResponse,
  ReferralView,
} from './dto/referrals.dto';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Anti-spam: invitation emails per user per day. */
const MAX_INVITES_PER_DAY = 10;

export function newReferralCode(name: string): string {
  const prefix =
    name
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 5) || 'BUDDY';
  let suffix = '';
  for (let i = 0; i < 4; i++)
    suffix += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `WXR-${prefix}-${suffix}`;
}

export const toReferralView = (r: Referral): ReferralView => ({
  id: r.id,
  name: r.name,
  email: r.email,
  status: r.status,
  ...(r.plan ? { plan: r.plan } : {}),
  createdAt: r.createdAt.toISOString(),
  ...(r.joinedAt ? { joinedAt: r.joinedAt.toISOString() } : {}),
});

@Injectable()
export class ReferralsService {
  private readonly logger = new Logger(ReferralsService.name);
  private readonly appName: string;
  private readonly clientOrigin: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.appName = config.get('APP_NAME', { infer: true });
    this.clientOrigin = new URL(
      config.get('CLIENT_APP_URL', { infer: true }),
    ).origin;
  }

  /** Every account has a code; older/admin-created accounts get one on first use. */
  async codeFor(userId: string): Promise<string> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { referralCode: true, name: true },
    });
    if (user.referralCode) return user.referralCode;
    for (let i = 0; ; i++) {
      try {
        const { referralCode } = await this.prisma.user.update({
          where: { id: userId },
          data: { referralCode: newReferralCode(user.name) },
          select: { referralCode: true },
        });
        return referralCode!;
      } catch (e) {
        if (
          i < 4 &&
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2002'
        )
          continue;
        throw e;
      }
    }
  }

  async overview(userId: string): Promise<ReferralsResponse> {
    const [code, referrals, earned] = await Promise.all([
      this.codeFor(userId),
      this.prisma.referral.findMany({
        where: { referrerId: userId },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.tokenGrant.aggregate({
        where: { userId, source: 'referral', referral: { referrerId: userId } },
        _sum: { amount: true },
      }),
    ]);
    return {
      code,
      rewards: { referrer: REFERRER_REWARD, newStudent: NEW_STUDENT_REWARD },
      tokensEarned: earned._sum.amount ?? 0,
      referrals: referrals.map(toReferralView),
    };
  }

  /** B2 — records the invitation and emails the buddy your code (max 10 emails a day). */
  async invite(userId: string, dto: InviteBuddyDto): Promise<ReferralView> {
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, name: true },
    });
    if (dto.email === me.email)
      throw AppException.badRequest("You can't invite yourself.", {
        email: "You can't invite yourself.",
      });

    const since = new Date(Date.now() - 86_400_000);
    if (
      (await this.prisma.referral.count({
        where: { referrerId: userId, createdAt: { gte: since } },
      })) >= MAX_INVITES_PER_DAY
    )
      throw AppException.rateLimited(
        "You've sent the maximum number of invitations for today. Try again tomorrow.",
      );

    let referral: Referral;
    try {
      referral = await this.prisma.referral.create({
        data: { referrerId: userId, name: dto.name, email: dto.email },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw AppException.conflict(
          ErrorCode.DUPLICATE_INVITE,
          "You've already invited this email address.",
        );
      throw e;
    }

    // Don't email people who already have an account.
    const exists = await this.prisma.user.count({
      where: { email: dto.email },
    });
    if (!exists) {
      try {
        const code = await this.codeFor(userId);
        await this.mail.send(
          inviteEmail(
            this.appName,
            dto.email,
            dto.name,
            me.name,
            code,
            `${this.clientOrigin}/signup?ref=${encodeURIComponent(code)}`,
          ),
        );
      } catch (e) {
        this.logger.warn(`invite email not queued: ${(e as Error).message}`);
      }
    }
    return toReferralView(referral);
  }
}
