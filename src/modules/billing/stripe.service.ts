import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { ClientLinks } from '../../common/http/client-origin';
import type { AppConfig } from '../../config/app-config';

export interface CheckoutParams {
  paymentId: string;
  userId: string;
  email: string;
  itemName: string;
  description: string;
  amountAud: number;
  /** Frontend path to return to when the customer cancels. */
  cancelPath: string;
}

/** Thin wrapper so the rest of the app (and tests) never touch the SDK directly. */
@Injectable()
export class StripeService {
  private readonly client: Stripe | null;
  private readonly webhookSecret: string | undefined;

  constructor(
    @Inject(ConfigService) config: AppConfig,
    private readonly links: ClientLinks,
  ) {
    const key = config.get('STRIPE_SECRET_KEY', { infer: true });
    this.client = key
      ? new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000 })
      : null;
    this.webhookSecret = config.get('STRIPE_WEBHOOK_SECRET', { infer: true });
  }

  get configured() {
    return Boolean(this.client && this.webhookSecret);
  }

  private stripe(): Stripe {
    if (!this.client || !this.webhookSecret)
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.PAYMENTS_UNAVAILABLE,
        'Online payments are not available right now. Please try again later.',
      );
    return this.client;
  }

  /** Hosted Stripe Checkout in AUD. Stripe also issues the invoice/receipt email. */
  async createCheckout(
    p: CheckoutParams,
  ): Promise<{ id: string; url: string }> {
    const session = await this.stripe().checkout.sessions.create(
      {
        mode: 'payment',
        currency: 'aud',
        customer_email: p.email,
        client_reference_id: p.paymentId,
        metadata: { paymentId: p.paymentId, userId: p.userId },
        payment_intent_data: {
          metadata: { paymentId: p.paymentId, userId: p.userId },
        },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'aud',
              unit_amount: Math.round(p.amountAud * 100),
              product_data: {
                name: p.itemName,
                description: p.description.slice(0, 300) || undefined,
              },
            },
          },
        ],
        invoice_creation: { enabled: true },
        success_url: this.links.to('/profile?tab=billing&updated=1'),
        cancel_url: this.links.to(p.cancelPath),
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60, // 1 hour
      },
      { idempotencyKey: `checkout-${p.paymentId}` },
    );
    if (!session.url) throw new Error('Stripe returned no checkout URL');
    return { id: session.id, url: session.url };
  }

  /** What happened to a checkout. Short timeout: a page is waiting for the answer. */
  async checkoutStatus(sessionId: string): Promise<{
    paid: boolean;
    expired: boolean;
    paymentIntentId: string | null;
  }> {
    const s = await this.stripe().checkout.sessions.retrieve(
      sessionId,
      {},
      { timeout: 4_000, maxNetworkRetries: 0 },
    );
    const intent = s.payment_intent;
    return {
      paid: s.payment_status === 'paid',
      expired: s.status === 'expired',
      paymentIntentId:
        typeof intent === 'string' ? intent : (intent?.id ?? null),
    };
  }

  /** Verifies the Stripe-Signature header against the raw body. Throws on mismatch. */
  verifyWebhook(rawBody: Buffer, signature: string): Stripe.Event {
    const stripe = this.stripe();
    try {
      return stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.webhookSecret!,
      );
    } catch {
      throw AppException.badRequest('The webhook signature is not valid.');
    }
  }

  async refund(
    paymentIntentId: string,
    paymentId: string,
  ): Promise<Stripe.Refund> {
    return this.stripe().refunds.create(
      { payment_intent: paymentIntentId, metadata: { paymentId } },
      { idempotencyKey: `refund-${paymentId}` },
    );
  }
}
