import { Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { PlanView } from '../catalog/dto/pricing.dto';
import { PricingService } from '../catalog/pricing.service';
import type { EntitlementsResponse } from './dto/billing.dto';

const DAY_MS = 86_400_000;
type Db = PrismaClient | Prisma.TransactionClient;

export interface CaseAccessInfo {
  id: string;
  access: string;
  modes: string[];
}

/**
 * Plan state and Examiner balance (BUSINESS_LOGIC §1.2), with the two documented changes:
 * - every plan purchase is recorded as a `plan` token grant, so each purchase grants its attempts
 *   and attempts never expire (planAllowance = sum of plan grants);
 * - pass end dates are stored (`planEndsAt`), so buying while active extends the pass.
 */
@Injectable()
export class EntitlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  async forUser(
    userId: string,
    db: Db = this.prisma,
  ): Promise<EntitlementsResponse> {
    const [user, grants, used] = await Promise.all([
      db.user.findUniqueOrThrow({
        where: { id: userId },
        select: { plan: true, planStartedAt: true, planEndsAt: true },
      }),
      db.tokenGrant.groupBy({
        by: ['source'],
        where: { userId },
        _sum: { amount: true },
      }),
      db.examAttempt.count({ where: { userId } }),
    ]);
    const plan = await this.pricing.plan(user.plan);
    const now = Date.now();

    const ends =
      user.planEndsAt?.getTime() ??
      (user.planStartedAt && plan.durationDays
        ? user.planStartedAt.getTime() + plan.durationDays * DAY_MS
        : null);
    const planActive = ends === null || ends > now;

    const planAllowance = grants
      .filter((g) => g.source === 'plan')
      .reduce((s, g) => s + (g._sum.amount ?? 0), 0);
    const bonus = grants
      .filter((g) => g.source !== 'plan')
      .reduce((s, g) => s + (g._sum.amount ?? 0), 0);
    const total = planAllowance + bonus;

    return {
      plan,
      planActive,
      startedAt: user.planStartedAt?.toISOString().slice(0, 10) ?? null,
      endsAt: ends === null ? null : new Date(ends).toISOString(),
      daysLeft:
        ends === null ? null : Math.max(0, Math.ceil((ends - now) / DAY_MS)),
      fullLibrary: plan.fullLibrary && planActive,
      examiner: {
        planAllowance,
        bonus,
        used,
        total,
        remaining: Math.max(0, total - used),
      },
      serverNow: new Date(now).toISOString(),
    };
  }

  static caseLocked(
    ent: Pick<EntitlementsResponse, 'fullLibrary'>,
    c: Pick<CaseAccessInfo, 'access'>,
  ) {
    return c.access === 'premium' && !ent.fullLibrary;
  }

  /** Why a Coach report can't be submitted (BUSINESS_LOGIC §1.4), or null. */
  static coachBlocker(
    ent: Pick<EntitlementsResponse, 'fullLibrary' | 'planActive'> & {
      plan: Pick<PlanView, 'fullLibrary' | 'name'>;
    },
    c: CaseAccessInfo,
    hasCoachReport: boolean,
  ): { code: 'CASE_LOCKED' | 'COACH_LIMIT_REACHED'; message: string } | null {
    if (EntitlementsService.caseLocked(ent, c))
      return {
        code: 'CASE_LOCKED',
        message:
          ent.plan.fullLibrary && !ent.planActive
            ? `Your ${ent.plan.name} has ended. Renew to keep practising the full case library.`
            : 'This case is part of the full library. Free Access includes the Elbow and Knee cases.',
      };
    if (!ent.fullLibrary && hasCoachReport)
      return {
        code: 'COACH_LIMIT_REACHED',
        message:
          "You've completed this free case. Choose a pass to practise it again and unlock the full library.",
      };
    return null;
  }

  /** Why an Examiner attempt can't be started (BUSINESS_LOGIC §1.5), or null. */
  static examBlocker(
    ent: Pick<EntitlementsResponse, 'fullLibrary' | 'examiner'>,
    c: CaseAccessInfo,
  ): {
    code: 'EXAM_NOT_AVAILABLE' | 'CASE_LOCKED' | 'NO_EXAMINER_ATTEMPTS';
    message: string;
  } | null {
    if (!c.modes.includes('exam'))
      return {
        code: 'EXAM_NOT_AVAILABLE',
        message: "Examiner Mode isn't available for this case.",
      };
    if (EntitlementsService.caseLocked(ent, c))
      return {
        code: 'CASE_LOCKED',
        message:
          'This case is part of the full library. Choose a pass to unlock it.',
      };
    if (ent.examiner.remaining <= 0)
      return {
        code: 'NO_EXAMINER_ATTEMPTS',
        message:
          ent.examiner.total === 0
            ? "Examiner Mode needs Examiner attempts. They're included with the Semester Pass and Professional Annual, or available as top-ups."
            : "You've used all of your Examiner attempts. Top up to keep testing yourself, or keep practising in Coach Mode.",
      };
    return null;
  }
}
