import { Injectable } from '@nestjs/common';
import type { PlanId } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { sessionUserSelect, toSessionUser } from '../auth/session-user';
import { PricingService } from '../catalog/pricing.service';
import type { CheckoutResponse } from './dto/billing.dto';
import { EntitlementsService } from './entitlements.service';
import { FulfilmentService } from './fulfilment.service';
import { StripeService } from './stripe.service';

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly entitlements: EntitlementsService,
    private readonly stripe: StripeService,
    private readonly fulfilment: FulfilmentService,
  ) {}

  /** P4 — buy a pass (Stripe) or return to Free Access. */
  async plan(userId: string, planId: PlanId): Promise<CheckoutResponse> {
    const plan = await this.pricing.plan(planId);

    if (planId === 'free') {
      const ent = await this.entitlements.forUser(userId);
      if (ent.plan.id !== 'free' && ent.planActive)
        throw AppException.blocked(
          ErrorCode.PLAN_ACTIVE,
          `Your ${ent.plan.name} is active until ${ent.endsAt?.slice(0, 10)}. You'll return to Free Access automatically when it ends.`,
        );
      const user = await this.prisma.user.update({
        where: { id: userId },
        data: { plan: 'free', planStartedAt: null, planEndsAt: null },
        select: sessionUserSelect,
      });
      return { user: toSessionUser(user) };
    }

    return this.start(userId, {
      itemType: 'plan',
      itemId: planId,
      item: plan.name,
      amountAud: plan.priceAud,
      tokens: plan.examinerAttempts,
      planDays: plan.durationDays ?? 0,
      description: `${plan.period} access${plan.examinerAttempts ? ` · ${plan.examinerAttempts} Examiner attempts` : ''}`,
      cancelPath: `/checkout?plan=${planId}`,
    });
  }

  /** P5 — buy Examiner top-ups or Exam Elite™. */
  async product(userId: string, productId: string): Promise<CheckoutResponse> {
    const product = (await this.pricing.get()).products[
      productId as keyof Awaited<ReturnType<PricingService['get']>>['products']
    ];
    if (!product)
      throw AppException.badRequest('Choose a valid product.', {
        productId: 'Choose a valid product.',
      });
    return this.start(userId, {
      itemType: 'product',
      itemId: productId,
      item: product.name,
      amountAud: product.priceAud,
      tokens: product.tokens,
      planDays: null,
      description: product.description,
      cancelPath: '/pricing',
    });
  }

  private async start(
    userId: string,
    item: {
      itemType: 'plan' | 'product';
      itemId: string;
      item: string;
      amountAud: number;
      tokens: number;
      planDays: number | null;
      description: string;
      cancelPath: string;
    },
  ): Promise<CheckoutResponse> {
    // Fail fast (before creating a payment row) when Stripe isn't configured and money is due.
    if (item.amountAud > 0 && !this.stripe.configured)
      throw new AppException(
        503,
        ErrorCode.PAYMENTS_UNAVAILABLE,
        'Online payments are not available right now. Please try again later.',
      );

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true },
    });
    const payment = await this.prisma.payment.create({
      data: {
        userId,
        itemType: item.itemType,
        itemId: item.itemId,
        item: item.item,
        amountAud: item.amountAud,
        tokens: item.tokens,
        planDays: item.planDays,
      },
    });

    // A $0 price (set by an admin) needs no card: fulfil immediately.
    if (item.amountAud === 0) {
      await this.fulfilment.markPaid(payment.id);
      return { paymentId: payment.id };
    }

    try {
      const session = await this.stripe.createCheckout({
        paymentId: payment.id,
        userId,
        email: user.email,
        itemName: item.item,
        description: item.description,
        amountAud: item.amountAud,
        cancelPath: item.cancelPath,
      });
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { stripeSessionId: session.id },
      });
      return { checkoutUrl: session.url, paymentId: payment.id };
    } catch (e) {
      await this.fulfilment.markFailed(payment.id, 'failed');
      throw e;
    }
  }
}
