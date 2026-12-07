import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import type Stripe from 'stripe';
import { AppException } from '../../common/errors/app.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { Public } from '../auth/decorators/auth.decorators';
import { FulfilmentService } from './fulfilment.service';
import { StripeService } from './stripe.service';

/**
 * P6 — Stripe webhook (server-to-server, verified by signature, not by session).
 * Configure in Stripe: endpoint `https://<api>/api/webhooks/payments`, events
 * checkout.session.completed, checkout.session.async_payment_succeeded,
 * checkout.session.async_payment_failed, checkout.session.expired, charge.refunded.
 */
@ApiExcludeController()
@Controller('webhooks')
export class WebhookController {
  private readonly logger = new Logger('StripeWebhook');

  constructor(
    private readonly stripe: StripeService,
    private readonly fulfilment: FulfilmentService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @SkipThrottle()
  @HttpCode(HttpStatus.OK)
  @Post('payments')
  async handle(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ) {
    if (!req.rawBody || !signature)
      throw AppException.badRequest('The webhook signature is missing.');
    const event = this.stripe.verifyWebhook(req.rawBody, signature);

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const s = event.data.object;
        if (s.payment_status === 'paid') {
          const id = await this.paymentIdFor(s);
          if (id)
            await this.fulfilment.markPaid(id, this.intentId(s.payment_intent));
        }
        break;
      }
      case 'checkout.session.async_payment_failed':
      case 'checkout.session.expired': {
        const id = await this.paymentIdFor(event.data.object);
        if (id)
          await this.fulfilment.markFailed(
            id,
            event.type === 'checkout.session.expired' ? 'canceled' : 'failed',
          );
        break;
      }
      case 'charge.refunded': {
        const charge = event.data.object;
        const intent = this.intentId(charge.payment_intent);
        // Only full refunds reverse the purchase; partial refunds are left to an admin.
        if (intent && charge.amount_refunded >= charge.amount) {
          const payment = await this.prisma.payment.findUnique({
            where: { stripePaymentIntentId: intent },
            select: { id: true },
          });
          if (payment) await this.fulfilment.markRefunded(payment.id);
        }
        break;
      }
      default:
        break; // acknowledged, not used
    }
    return { received: true };
  }

  private intentId(v: string | Stripe.PaymentIntent | null): string | null {
    return typeof v === 'string' ? v : (v?.id ?? null);
  }

  /** Our payment id from metadata, cross-checked against the stored session id. */
  private async paymentIdFor(
    s: Stripe.Checkout.Session,
  ): Promise<string | null> {
    const id = s.metadata?.paymentId ?? s.client_reference_id;
    if (!id) return null;
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      select: { id: true, stripeSessionId: true },
    });
    if (
      !payment ||
      (payment.stripeSessionId && payment.stripeSessionId !== s.id)
    ) {
      this.logger.warn(`Webhook for unknown payment ${id} / session ${s.id}`);
      return null;
    }
    return payment.id;
  }
}
