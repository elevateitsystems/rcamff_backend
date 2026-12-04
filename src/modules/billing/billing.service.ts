import { Injectable } from '@nestjs/common';
import type { Payment, TokenGrant } from '@prisma/client';
import { receiptNumber } from '../../mail/templates/billing.templates';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  BillingResponse,
  PaymentView,
  TokenGrantView,
} from './dto/billing.dto';

export const toPaymentView = (p: Payment): PaymentView => ({
  id: p.id,
  receipt: receiptNumber(p.receiptNo),
  item: p.item,
  itemType: p.itemType,
  itemId: p.itemId,
  amountAud: Number(p.amountAud),
  status: p.status,
  createdAt: p.createdAt.toISOString(),
  paidAt: p.paidAt?.toISOString() ?? null,
  refundedAt: p.refundedAt?.toISOString() ?? null,
});

export const toGrantView = (g: TokenGrant): TokenGrantView => ({
  id: g.id,
  source: g.source.replace('_', '-'),
  amount: g.amount,
  label: g.label,
  createdAt: g.createdAt.toISOString(),
});

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

  /** Completed payments only (paid or refunded), newest first. */
  async ledger(userId: string): Promise<BillingResponse> {
    const [payments, grants, attempts] = await Promise.all([
      this.prisma.payment.findMany({
        where: { userId, status: { in: ['paid', 'refunded'] } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.tokenGrant.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.examAttempt.findMany({
        where: { userId },
        orderBy: { startedAt: 'desc' },
        take: 500,
        select: {
          id: true,
          caseId: true,
          caseCode: true,
          startedAt: true,
          status: true,
        },
      }),
    ]);
    return {
      payments: payments.map(toPaymentView),
      grants: grants.map(toGrantView),
      attempts: attempts.map((a) => ({
        ...a,
        startedAt: a.startedAt.toISOString(),
      })),
    };
  }
}
