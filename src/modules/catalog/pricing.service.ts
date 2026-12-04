import { Injectable } from '@nestjs/common';
import type { Plan, PlanId, Product } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { PlanView, PricingResponse, ProductView } from './dto/pricing.dto';
import { PRODUCT_IDS, ProductId } from './pricing.defaults';

const CACHE_MS = 15_000;

export function formatAud(amount: number) {
  return amount === 0
    ? '$0'
    : `AUD $${amount.toLocaleString('en-AU', { maximumFractionDigits: 2 })}`;
}

export function periodLabel(days: number | null) {
  if (days === null) return 'Elbow + Knee cases';
  if (days === 365) return '1 year';
  return `${days} days`;
}

export const toPlanView = (p: Plan): PlanView => {
  const priceAud = Number(p.priceAud);
  return {
    id: p.id,
    name: p.name,
    priceAud,
    price: formatAud(priceAud),
    durationDays: p.durationDays,
    period: periodLabel(p.durationDays),
    fullLibrary: p.fullLibrary,
    examinerAttempts: p.examinerAttempts,
    summary: p.summary,
    features: p.features,
  };
};

export const toProductView = (p: Product): ProductView => ({
  id: p.id,
  name: p.name,
  priceAud: Number(p.priceAud),
  tokens: p.tokens,
  description: p.description,
  expires: p.expires,
});

/**
 * Current pricing. Read on every pricing page, checkout and entitlement check, so it is
 * cached briefly in memory; admin edits call invalidate() so they apply immediately here
 * (other instances catch up within CACHE_MS).
 */
@Injectable()
export class PricingService {
  private cache: { at: number; value: PricingResponse } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  invalidate() {
    this.cache = null;
  }

  async get(): Promise<PricingResponse> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS)
      return this.cache.value;
    const [plans, products] = await Promise.all([
      this.prisma.plan.findMany(),
      this.prisma.product.findMany({ orderBy: { position: 'asc' } }),
    ]);
    const planMap = Object.fromEntries(
      plans.map((p) => [p.id, toPlanView(p)]),
    ) as Record<PlanId, PlanView>;
    const productMap = Object.fromEntries(
      products
        .filter((p) => (PRODUCT_IDS as readonly string[]).includes(p.id))
        .map((p) => [p.id, toProductView(p)]),
    ) as Record<ProductId, ProductView>;
    if (!planMap.free || !planMap.semester || !planMap.annual)
      throw new Error('Pricing is not seeded. Run `yarn db:seed`.');
    const value: PricingResponse = { plans: planMap, products: productMap };
    this.cache = { at: Date.now(), value };
    return value;
  }

  async plan(id: PlanId): Promise<PlanView> {
    return (await this.get()).plans[id];
  }
}
