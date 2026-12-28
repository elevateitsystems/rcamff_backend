import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiErrors, ApiSession } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/auth.decorators';
import { BillingService } from './billing.service';
import { CheckoutService } from './checkout.service';
import {
  BillingResponse,
  CheckoutPlanDto,
  CheckoutProductDto,
  CheckoutResponse,
  EntitlementsResponse,
} from './dto/billing.dto';
import { EntitlementsService } from './entitlements.service';
import { PaymentSyncService } from './payment-sync.service';

@ApiTags('Billing')
@ApiSession()
@Controller()
export class BillingController {
  constructor(
    private readonly entitlements: EntitlementsService,
    private readonly billing: BillingService,
    private readonly checkout: CheckoutService,
    private readonly sync: PaymentSyncService,
  ) {}

  @ApiOperation({ summary: 'P2 · Plan state and Examiner balance' })
  @ApiOkResponse({ type: EntitlementsResponse })
  @Get('me/entitlements')
  async get(@CurrentAuth() auth: AuthContext) {
    await this.sync.syncUser(auth.userId);
    return this.entitlements.forUser(auth.userId);
  }

  @ApiOperation({
    summary: 'P3 · Payments, token grants and attempts (Billing tab ledger)',
  })
  @ApiOkResponse({ type: BillingResponse })
  @Get('me/billing')
  async ledger(@CurrentAuth() auth: AuthContext) {
    await this.sync.syncUser(auth.userId);
    return this.billing.ledger(auth.userId);
  }

  @ApiOperation({
    summary:
      'P4 · Buy a pass (returns a Stripe Checkout URL) or return to Free Access',
    description:
      'Paid plans: redirect the browser to `checkoutUrl`. The pass is activated by the payment webhook, or when the student next loads `/me/entitlements` or `/me/billing` if the webhook has not arrived; buying while a pass is active **extends** it. ' +
      'Each purchase adds its included Examiner attempts (they never expire). Choosing `free` is blocked (422 `PLAN_ACTIVE`) while a paid pass is active.',
  })
  @ApiOkResponse({ type: CheckoutResponse })
  @ApiErrors(400, 422, 503)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('checkout/plan')
  plan(@CurrentAuth() auth: AuthContext, @Body() dto: CheckoutPlanDto) {
    return this.checkout.plan(auth.userId, dto.planId);
  }

  @ApiOperation({
    summary:
      'P5 · Buy Examiner top-ups or Exam Elite™ (returns a Stripe Checkout URL)',
  })
  @ApiOkResponse({ type: CheckoutResponse })
  @ApiErrors(400, 503)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('checkout/product')
  product(@CurrentAuth() auth: AuthContext, @Body() dto: CheckoutProductDto) {
    return this.checkout.product(auth.userId, dto.productId);
  }
}
