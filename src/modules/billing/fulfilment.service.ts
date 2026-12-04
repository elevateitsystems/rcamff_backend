import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Payment, PlanId, Prisma, TokenSource } from '@prisma/client';
import type { AppConfig } from '../../config/app-config';
import { MailService } from '../../mail/mail.service';
import {
  receiptEmail,
  receiptNumber,
  refundEmail,
} from '../../mail/templates/billing.templates';
import { PrismaService } from '../../prisma/prisma.service';
import {
  NEW_STUDENT_REWARD,
  REFERRER_REWARD,
} from '../catalog/pricing.defaults';

const DAY_MS = 86_400_000;
type Tx = Prisma.TransactionClient;

const productSource = (itemId: string): TokenSource =>
  itemId === 'exam-elite' ? 'exam_elite' : 'top_up';

/**
 * Applies the effects of money moving. Every method is idempotent: the payment status change is
 * the lock (`updateMany … where status`), so webhook retries and duplicate events are harmless.
 */
@Injectable()
export class FulfilmentService {
  private readonly logger = new Logger(FulfilmentService.name);
  private readonly appName: string;
  private readonly billingUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.appName = config.get('APP_NAME', { infer: true });
    this.billingUrl = `${new URL(config.get('CLIENT_APP_URL', { infer: true })).origin}/profile?tab=billing`;
  }

  /** Payment confirmed → activate/extend the pass or add tokens, reward referrals, email a receipt. */
  async markPaid(
    paymentId: string,
    paymentIntentId?: string | null,
  ): Promise<boolean> {
    const now = new Date();
    const payment = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payment.updateMany({
        where: {
          id: paymentId,
          status: { in: ['pending', 'failed', 'canceled'] },
        },
        data: {
          status: 'paid',
          paidAt: now,
          ...(paymentIntentId
            ? { stripePaymentIntentId: paymentIntentId }
            : {}),
        },
      });
      if (count !== 1) return null; // already fulfilled (or refunded)
      const p = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      if (p.itemType === 'plan') await this.activatePlan(tx, p, now);
      else if (p.tokens > 0)
        await tx.tokenGrant.create({
          data: {
            userId: p.userId,
            source: productSource(p.itemId),
            amount: p.tokens,
            label: p.item,
            paymentId: p.id,
          },
        });
      return p;
    });
    if (!payment) return false;
    this.logger.log(`Payment ${paymentId} fulfilled (${payment.item})`);
    await this.sendReceipt(payment, false);
    return true;
  }

  /** A pass purchase starts now, or extends the current pass when one is active (no lost days). */
  private async activatePlan(tx: Tx, p: Payment, now: Date) {
    // Serialise concurrent purchases for the same user.
    await tx.$executeRaw`SELECT 1 FROM users WHERE id = ${p.userId} FOR UPDATE`;
    const user = await tx.user.findUniqueOrThrow({
      where: { id: p.userId },
      select: { plan: true, planStartedAt: true, planEndsAt: true },
    });
    const days = p.planDays ?? 0;
    const active =
      user.plan !== 'free' && user.planEndsAt && user.planEndsAt > now;
    const base = active ? user.planEndsAt! : now;
    await tx.user.update({
      where: { id: p.userId },
      data: {
        plan: p.itemId as PlanId,
        planStartedAt: active ? user.planStartedAt : now,
        planEndsAt: new Date(base.getTime() + days * DAY_MS),
      },
    });
    if (p.tokens > 0)
      await tx.tokenGrant.create({
        data: {
          userId: p.userId,
          source: 'plan',
          amount: p.tokens,
          label: `${p.item} — included Examiner attempts`,
          paymentId: p.id,
        },
      });
    await this.rewardReferral(tx, p.userId, p.itemId, now);
  }

  /** First eligible pass bought by a referred student: referrer +3, new student +2 (once). */
  private async rewardReferral(
    tx: Tx,
    userId: string,
    planId: string,
    now: Date,
  ) {
    if (planId !== 'semester' && planId !== 'annual') return;
    const referral = await tx.referral.findUnique({
      where: { referredUserId: userId },
      select: { id: true, referrerId: true, name: true, rewardedAt: true },
    });
    if (!referral || referral.rewardedAt) return;
    const { count } = await tx.referral.updateMany({
      where: { id: referral.id, rewardedAt: null },
      data: { rewardedAt: now, status: 'joined', plan: planId, joinedAt: now },
    });
    if (count !== 1) return;
    await tx.tokenGrant.createMany({
      data: [
        {
          userId: referral.referrerId,
          source: 'referral',
          amount: REFERRER_REWARD,
          label: `Study Buddy reward — ${referral.name} joined`,
          referralId: referral.id,
        },
        {
          userId,
          source: 'referral',
          amount: NEW_STUDENT_REWARD,
          label: 'Study Buddy welcome reward',
          referralId: referral.id,
        },
      ],
    });
  }

  /** Refund completed → reverse what the payment granted. */
  async markRefunded(paymentId: string): Promise<boolean> {
    const now = new Date();
    const payment = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payment.updateMany({
        where: { id: paymentId, status: 'paid' },
        data: { status: 'refunded', refundedAt: now },
      });
      if (count !== 1) return null;
      const p = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      if (p.tokens > 0)
        await tx.tokenGrant.create({
          data: {
            userId: p.userId,
            source: p.itemType === 'plan' ? 'plan' : productSource(p.itemId),
            amount: -p.tokens,
            label: `Refunded — ${p.item}`,
            paymentId: p.id,
          },
        });
      if (p.itemType === 'plan') {
        await tx.$executeRaw`SELECT 1 FROM users WHERE id = ${p.userId} FOR UPDATE`;
        const user = await tx.user.findUniqueOrThrow({
          where: { id: p.userId },
          select: { planEndsAt: true },
        });
        const end = user.planEndsAt
          ? new Date(user.planEndsAt.getTime() - (p.planDays ?? 0) * DAY_MS)
          : null;
        await tx.user.update({
          where: { id: p.userId },
          data:
            end && end > now
              ? { planEndsAt: end }
              : { plan: 'free', planStartedAt: null, planEndsAt: null },
        });
      }
      return p;
    });
    if (!payment) return false;
    this.logger.log(`Payment ${paymentId} refunded (${payment.item})`);
    await this.sendReceipt(payment, true);
    return true;
  }

  async markFailed(paymentId: string, status: 'failed' | 'canceled') {
    await this.prisma.payment.updateMany({
      where: { id: paymentId, status: 'pending' },
      data: { status },
    });
  }

  private async sendReceipt(p: Payment, refund: boolean) {
    try {
      const user = await this.prisma.user.findUniqueOrThrow({
        where: { id: p.userId },
        select: { name: true, email: true },
      });
      const detail =
        p.itemType === 'plan'
          ? refund
            ? 'Access from this pass has been removed.'
            : `Your ${p.item} is active${p.tokens ? ` and includes ${p.tokens} Examiner attempts` : ''}.`
          : refund
            ? `${p.tokens} Examiner attempts have been removed from your balance.`
            : `${p.tokens} Examiner attempts have been added to your balance. They never expire.`;
      const info = {
        receipt: receiptNumber(p.receiptNo),
        item: p.item,
        amountAud: Number(p.amountAud),
        date: (refund ? p.refundedAt : p.paidAt) ?? new Date(),
        detail,
      };
      await this.mail.send(
        refund
          ? refundEmail(
              this.appName,
              user.email,
              user.name,
              info,
              this.billingUrl,
            )
          : receiptEmail(
              this.appName,
              user.email,
              user.name,
              info,
              this.billingUrl,
            ),
      );
    } catch (e) {
      this.logger.warn(
        `receipt email not queued for ${p.id}: ${(e as Error).message}`,
      );
    }
  }
}
