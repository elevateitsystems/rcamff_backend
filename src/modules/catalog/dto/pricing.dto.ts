import { ApiProperty } from '@nestjs/swagger';
import { PlanId } from '@prisma/client';

export class PlanView {
  @ApiProperty({ enum: PlanId, example: 'semester' })
  id!: PlanId;
  /** @example Semester Pass */
  name!: string;
  /** @example 99 */
  priceAud!: number;
  /** Display price. @example AUD $99 */
  price!: string;
  /** Null for the free plan (no expiry). @example 120 */
  durationDays!: number | null;
  /** @example 120 days */
  period!: string;
  /** Paid passes unlock the full case library. */
  fullLibrary!: boolean;
  /** Examiner attempts included with each purchase. @example 3 */
  examinerAttempts!: number;
  summary!: string;
  features!: string[];
}

export class ProductView {
  /** @example topup-3 */
  @ApiProperty({ enum: ['topup-1', 'topup-3', 'topup-5', 'exam-elite'] })
  id!: string;
  /** @example Examiner Top-Up · 3 attempts */
  name!: string;
  /** @example 79 */
  priceAud!: number;
  /** @example 3 */
  tokens!: number;
  description!: string;
  /** Always false: Examiner attempts never expire. */
  expires!: boolean;
}

export class PricingPlans {
  free!: PlanView;
  semester!: PlanView;
  annual!: PlanView;
}

export class PricingProducts {
  @ApiProperty({ name: 'topup-1', type: ProductView })
  'topup-1'!: ProductView;
  @ApiProperty({ name: 'topup-3', type: ProductView })
  'topup-3'!: ProductView;
  @ApiProperty({ name: 'topup-5', type: ProductView })
  'topup-5'!: ProductView;
  @ApiProperty({ name: 'exam-elite', type: ProductView })
  'exam-elite'!: ProductView;
}

/** `ResolvedPricing` — current plans and products. */
export class PricingResponse {
  plans!: PricingPlans;
  products!: PricingProducts;
}
