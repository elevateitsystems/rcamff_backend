import { Global, Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { CheckoutService } from './checkout.service';
import { EntitlementsService } from './entitlements.service';
import { FulfilmentService } from './fulfilment.service';
import { PaymentSyncService } from './payment-sync.service';
import { StripeService } from './stripe.service';
import { WebhookController } from './webhook.controller';

@Global()
@Module({
  controllers: [BillingController, WebhookController],
  providers: [
    EntitlementsService,
    BillingService,
    CheckoutService,
    FulfilmentService,
    PaymentSyncService,
    StripeService,
  ],
  exports: [EntitlementsService, FulfilmentService, StripeService],
})
export class BillingModule {}
