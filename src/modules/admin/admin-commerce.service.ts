import { HttpStatus, Injectable } from '@nestjs/common';
import type { PlanId, Prisma } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { toGrantView, toPaymentView } from '../billing/billing.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { FulfilmentService } from '../billing/fulfilment.service';
import { StripeService } from '../billing/stripe.service';
import {
  DEFAULT_PLANS,
  DEFAULT_PRODUCTS,
  PRODUCT_IDS,
} from '../catalog/pricing.defaults';
import { PricingService } from '../catalog/pricing.service';
import type {
  AdminPaymentsQuery,
  AdminPaymentView,
  GrantTokensDto,
  GrantTokensResponse,
} from './dto/admin-billing.dto';
import type { AdminDashboardResponse } from './dto/admin-content.dto';
import type { PricingConfigDto } from './dto/admin-pricing.dto';

const PLAN_IDS: PlanId[] = ['free', 'semester', 'annual'];
const DAY_MS = 86_400_000;

@Injectable()
export class AdminCommerceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly stripe: StripeService,
    private readonly fulfilment: FulfilmentService,
    private readonly entitlements: EntitlementsService,
  ) {}

  // ───────────────────────── Pricing (PR1–PR3) ─────────────────────────

  async getPricing(): Promise<PricingConfigDto> {
    const [plans, products] = await Promise.all([
      this.prisma.plan.findMany(),
      this.prisma.product.findMany({ orderBy: { position: 'asc' } }),
    ]);
    const updated = [...plans, ...products]
      .map((x) => x.updatedAt.getTime())
      .reduce((a, b) => Math.max(a, b), 0);
    return {
      plans: Object.fromEntries(
        plans.map((p) => [
          p.id,
          {
            name: p.name,
            priceAud: Number(p.priceAud),
            durationDays: p.durationDays,
            examinerAttempts: p.examinerAttempts,
            summary: p.summary,
            features: p.features,
          },
        ]),
      ) as unknown as PricingConfigDto['plans'],
      products: Object.fromEntries(
        products
          .filter((p) => (PRODUCT_IDS as readonly string[]).includes(p.id))
          .map((p) => [
            p.id,
            {
              name: p.name,
              priceAud: Number(p.priceAud),
              tokens: p.tokens,
              description: p.description,
            },
          ]),
      ) as unknown as PricingConfigDto['products'],
      ...(updated ? { updatedAt: new Date(updated).toISOString() } : {}),
    };
  }

  /** PR2 — applies to new purchases only; existing passes and tokens are unchanged. */
  async savePricing(
    dto: PricingConfigDto,
    adminId: string,
  ): Promise<PricingConfigDto> {
    const fields: Record<string, string> = {};
    if (dto.plans.free.priceAud !== 0)
      fields['plans.free.priceAud'] = 'Free Access is always $0.';
    if (dto.plans.free.durationDays !== null)
      fields['plans.free.durationDays'] = 'Free Access does not expire.';
    for (const id of ['semester', 'annual'] as const)
      if (dto.plans[id].durationDays === null)
        fields[`plans.${id}.durationDays`] =
          'Paid passes need a duration of at least 1 day.';
    const first = Object.values(fields)[0];
    if (first) throw AppException.badRequest(first, fields);

    await this.prisma.$transaction([
      ...PLAN_IDS.map((id) => {
        const p = dto.plans[id];
        return this.prisma.plan.update({
          where: { id },
          data: {
            name: p.name,
            priceAud: p.priceAud,
            durationDays: p.durationDays,
            examinerAttempts: p.examinerAttempts,
            summary: p.summary,
            features: p.features,
            updatedById: adminId,
          },
        });
      }),
      ...PRODUCT_IDS.map((id) => {
        const p = dto.products[id];
        return this.prisma.product.update({
          where: { id },
          data: {
            name: p.name,
            priceAud: p.priceAud,
            tokens: p.tokens,
            ...(p.description !== undefined
              ? { description: p.description }
              : {}),
            updatedById: adminId,
          },
        });
      }),
    ]);
    this.pricing.invalidate();
    return this.getPricing();
  }

  /** PR3 — back to the shipped prices. */
  async restorePricing(adminId: string): Promise<PricingConfigDto> {
    await this.prisma.$transaction([
      ...PLAN_IDS.map((id) =>
        this.prisma.plan.update({
          where: { id },
          data: { ...DEFAULT_PLANS[id], updatedById: adminId },
        }),
      ),
      ...PRODUCT_IDS.map((id) =>
        this.prisma.product.update({
          where: { id },
          data: { ...DEFAULT_PRODUCTS[id], updatedById: adminId },
        }),
      ),
    ]);
    this.pricing.invalidate();
    return this.getPricing();
  }

  // ───────────────────────── Payments ─────────────────────────

  async payments(query: AdminPaymentsQuery): Promise<AdminPaymentView[]> {
    const q = query.q?.trim();
    const receipt = q?.match(/^(?:WXR-)?0*(\d{1,9})$/i);
    const where: Prisma.PaymentWhereInput = {
      status: query.status,
      ...(q
        ? receipt
          ? { receiptNo: Number(receipt[1]) }
          : {
              user: {
                OR: [
                  { email: { contains: q, mode: 'insensitive' } },
                  { name: { contains: q, mode: 'insensitive' } },
                ],
              },
            }
        : {}),
    };
    const rows = await this.prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 500,
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    return rows.map((p) => ({
      ...toPaymentView(p),
      tokens: p.tokens,
      member: p.user,
    }));
  }

  /**
   * Full refund through Stripe; the purchase is reversed straight away (the
   * `charge.refunded` webhook is then a no-op). Free ($0) grants are reversed directly.
   */
  async refund(paymentId: string): Promise<AdminPaymentView> {
    const p = await this.prisma.payment.findUnique({
      where: { id: paymentId },
    });
    if (!p) throw AppException.notFound('Payment not found.');
    if (p.status !== 'paid')
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.NOT_REFUNDABLE,
        'Only paid payments can be refunded.',
      );
    if (Number(p.amountAud) > 0) {
      if (!p.stripePaymentIntentId)
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.NOT_REFUNDABLE,
          'This payment has no Stripe charge to refund.',
        );
      if (!this.stripe.configured)
        throw new AppException(
          HttpStatus.SERVICE_UNAVAILABLE,
          ErrorCode.PAYMENTS_UNAVAILABLE,
          'Payments are not configured on this server.',
        );
      await this.stripe.refund(p.stripePaymentIntentId, p.id);
    }
    await this.fulfilment.markRefunded(p.id);
    const row = await this.prisma.payment.findUniqueOrThrow({
      where: { id: p.id },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    return { ...toPaymentView(row), tokens: row.tokens, member: row.user };
  }

  // ───────────────────────── Token adjustments ─────────────────────────

  async grantTokens(
    memberId: string,
    dto: GrantTokensDto,
    adminId: string,
  ): Promise<GrantTokensResponse> {
    return this.prisma.$transaction(async (tx) => {
      // Same lock as attempt start / plan activation, so the balance check is exact.
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM users WHERE id = ${memberId} FOR UPDATE`;
      if (!locked.length) throw AppException.notFound('Member not found.');
      if (dto.amount < 0) {
        const ent = await this.entitlements.forUser(memberId, tx);
        if (ent.examiner.remaining + dto.amount < 0)
          throw AppException.badRequest(
            `This member only has ${ent.examiner.remaining} Examiner attempts left.`,
            { amount: `At most ${ent.examiner.remaining} can be removed.` },
          );
      }
      const grant = await tx.tokenGrant.create({
        data: {
          userId: memberId,
          source: 'admin',
          amount: dto.amount,
          label: dto.label,
          createdById: adminId,
        },
      });
      const ent = await this.entitlements.forUser(memberId, tx);
      return { grant: toGrantView(grant), remaining: ent.examiner.remaining };
    });
  }

  // ───────────────────────── Dashboard (AD1) ─────────────────────────

  async dashboard(): Promise<AdminDashboardResponse> {
    const count = (groups: { status: string; _count: { _all: number } }[]) => {
      const by = Object.fromEntries(
        groups.map((g) => [g.status, g._count._all]),
      );
      return {
        total: (by.published ?? 0) + (by.draft ?? 0),
        published: by.published ?? 0,
      };
    };
    const since = new Date(Date.now() - 30 * DAY_MS);
    const [
      cases,
      articles,
      glossary,
      toolkit,
      testimonials,
      members,
      roles,
      facultyTotal,
      facultyActive,
      paid,
      paid30,
    ] = await Promise.all([
      this.prisma.case.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.kbArticle.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.glossaryTerm.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.toolkitResource.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.testimonial.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.user.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
      this.prisma.faculty.count(),
      this.prisma.faculty.count({ where: { active: true } }),
      this.prisma.payment.aggregate({
        where: { status: 'paid' },
        _sum: { amountAud: true },
        _count: { _all: true },
      }),
      this.prisma.payment.aggregate({
        where: { status: 'paid', paidAt: { gte: since } },
        _sum: { amountAud: true },
      }),
    ]);
    const t = count(testimonials);
    const memberBy = Object.fromEntries(
      members.map((m) => [m.status, m._count._all]),
    );
    const roleBy = Object.fromEntries(
      roles.map((r) => [r.role, r._count._all]),
    );
    return {
      cases: count(cases),
      articles: count(articles),
      glossary: count(glossary),
      toolkit: count(toolkit),
      testimonials: { ...t, pending: t.total - t.published },
      members: {
        total: (memberBy.active ?? 0) + (memberBy.suspended ?? 0),
        suspended: memberBy.suspended ?? 0,
        students: roleBy.student ?? 0,
        admins: (roleBy.admin ?? 0) + (roleBy.super_admin ?? 0),
      },
      faculty: { total: facultyTotal, active: facultyActive },
      revenue: {
        totalAud: Number(paid._sum.amountAud ?? 0),
        last30DaysAud: Number(paid30._sum.amountAud ?? 0),
        paidPayments: paid._count._all,
      },
    };
  }
}
