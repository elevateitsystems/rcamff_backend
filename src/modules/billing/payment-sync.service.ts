import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FulfilmentService } from './fulfilment.service';
import { StripeService } from './stripe.service';

const LOOK_BACK_MS = 7 * 86_400_000;
const MAX_CHECKED = 5;
const REUSE_MS = 3_000;

/**
 * Backup for the webhook: when a student with an unfinished checkout opens their account, asks
 * Stripe what happened to it. A paid checkout is fulfilled even if the webhook is late, missing or
 * misconfigured. `markPaid` is idempotent, so the webhook arriving as well changes nothing.
 */
@Injectable()
export class PaymentSyncService {
  private readonly logger = new Logger(PaymentSyncService.name);
  /** Pages load several billing endpoints at once: they share one check. */
  private readonly recent = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly fulfilment: FulfilmentService,
  ) {}

  /** Never throws: a Stripe problem must not stop the account page from loading. */
  syncUser(userId: string): Promise<void> {
    const running = this.recent.get(userId);
    if (running) return running;
    const check = this.check(userId)
      .catch((e: Error) =>
        this.logger.warn(`Payment check failed for ${userId}: ${e.message}`),
      )
      .finally(() => {
        setTimeout(() => this.recent.delete(userId), REUSE_MS).unref();
      });
    this.recent.set(userId, check);
    return check;
  }

  private async check(userId: string) {
    if (!this.stripe.configured) return;
    const pending = await this.prisma.payment.findMany({
      where: {
        userId,
        status: 'pending',
        stripeSessionId: { not: null },
        createdAt: { gt: new Date(Date.now() - LOOK_BACK_MS) },
      },
      orderBy: { createdAt: 'desc' },
      take: MAX_CHECKED,
      select: { id: true, stripeSessionId: true },
    });
    const results = await Promise.allSettled(
      pending.map(async (p) => {
        const s = await this.stripe.checkoutStatus(p.stripeSessionId!);
        if (s.paid) await this.fulfilment.markPaid(p.id, s.paymentIntentId);
        else if (s.expired) await this.fulfilment.markFailed(p.id, 'canceled');
      }),
    );
    for (const r of results)
      if (r.status === 'rejected')
        this.logger.warn(
          `Could not check a payment with Stripe: ${(r.reason as Error).message}`,
        );
  }
}
