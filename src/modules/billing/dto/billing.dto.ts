import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AttemptStatus, PaymentStatus, PlanId } from '@prisma/client';
import { IsIn } from 'class-validator';
import { PlanView } from '../../catalog/dto/pricing.dto';
import { PRODUCT_IDS } from '../../catalog/pricing.defaults';

export class ExaminerBalance {
  /** Attempts included with plan purchases. @example 3 */
  planAllowance!: number;
  /** Top-ups, Exam Elite™, referral rewards and adjustments. @example 3 */
  bonus!: number;
  /** Attempts started (any status). @example 2 */
  used!: number;
  /** @example 6 */
  total!: number;
  /** @example 4 */
  remaining!: number;
}

/** `Entitlements` (P2) — plan state and Examiner balance, computed on the server. */
export class EntitlementsResponse {
  plan!: PlanView;
  /** False when a paid pass has expired. */
  planActive!: boolean;
  /** Date the current pass started (YYYY-MM-DD). @example 2026-07-16 */
  startedAt!: string | null;
  /** When the current pass ends; null for free access. */
  endsAt!: string | null;
  /** Whole days left, rounded up; null for free access. @example 12 */
  daysLeft!: number | null;
  /** Active paid pass: full case library and unlimited Coach Mode. */
  fullLibrary!: boolean;
  examiner!: ExaminerBalance;
  /** Server clock, for countdowns. */
  serverNow!: string;
}

export class PaymentView {
  /** @example cmx8p6lf50001t6yooni9zuey */
  id!: string;
  /** @example WXR-000123 */
  receipt!: string;
  /** @example Examiner Top-Up · 3 attempts */
  item!: string;
  @ApiProperty({ enum: ['plan', 'product'] })
  itemType!: string;
  /** Plan or product id. @example topup-3 */
  itemId!: string;
  /** Amount actually charged (AUD). @example 79 */
  amountAud!: number;
  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;
  createdAt!: string;
  paidAt!: string | null;
  refundedAt!: string | null;
}

export class TokenGrantView {
  id!: string;
  @ApiProperty({ enum: ['plan', 'top-up', 'exam-elite', 'referral', 'admin'] })
  source!: string;
  /** Negative for reversals (refunds, corrections). @example 3 */
  amount!: number;
  /** @example Examiner Top-Up · 3 attempts */
  label!: string;
  createdAt!: string;
}

export class AttemptSummary {
  id!: string;
  /** @example chest-004 */
  caseId!: string;
  /** @example WXR-CHE-004 */
  caseCode!: string;
  startedAt!: string;
  @ApiProperty({ enum: AttemptStatus })
  status!: AttemptStatus;
}

/** P3 — the Billing tab ledger. */
export class BillingResponse {
  @ApiProperty({ type: [PaymentView] }) payments!: PaymentView[];
  @ApiProperty({ type: [TokenGrantView] }) grants!: TokenGrantView[];
  @ApiProperty({ type: [AttemptSummary] }) attempts!: AttemptSummary[];
}

export class CheckoutPlanDto {
  @ApiProperty({ enum: PlanId, example: 'semester' })
  @IsIn(Object.values(PlanId), { message: 'Choose a valid plan.' })
  planId!: PlanId;
}

export class CheckoutProductDto {
  @ApiProperty({ enum: PRODUCT_IDS, example: 'topup-3' })
  @IsIn(PRODUCT_IDS, { message: 'Choose a valid product.' })
  productId!: string;
}

/**
 * Paid items: `checkoutUrl` (redirect the browser to Stripe Checkout; the purchase is applied by the
 * webhook, then Stripe returns to `/profile?tab=billing&updated=1`). Free plan: `user` with plan = free.
 */
export class CheckoutResponse {
  @ApiPropertyOptional({
    example: 'https://checkout.stripe.com/c/pay/cs_test_…',
  })
  checkoutUrl?: string;
  /** Pending payment created for this checkout. */
  @ApiPropertyOptional()
  paymentId?: string;
  @ApiPropertyOptional({ description: 'SessionUser (free plan only)' })
  user?: object;
}
