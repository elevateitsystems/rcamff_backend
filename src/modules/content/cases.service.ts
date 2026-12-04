import { Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { isAdminRole, type AuthContext } from '../auth/auth.types';
import { EntitlementsService } from '../billing/entitlements.service';
import {
  attributionSelect,
  caseToStudent,
  toAttribution,
} from './content.mappers';
import type {
  AttributionDto,
  GoldStandardResponse,
  StudentCaseDto,
} from './dto/case.dto';

const withAttribution = {
  contributor: { select: attributionSelect },
  reviewer: { select: attributionSelect },
} as const;

@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** C1 — published cases, student-safe, with `locked` computed for this user. */
  async list(auth: AuthContext): Promise<StudentCaseDto[]> {
    const [cases, ent] = await Promise.all([
      this.prisma.case.findMany({
        where: { status: 'published' },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        include: withAttribution,
      }),
      this.entitlements.forUser(auth.userId),
    ]);
    return cases.map((c) =>
      caseToStudent(c, { locked: EntitlementsService.caseLocked(ent, c) }),
    );
  }

  /** C2 — one published case. */
  async get(auth: AuthContext, id: string): Promise<StudentCaseDto> {
    const [c, ent] = await Promise.all([
      this.prisma.case.findFirst({
        where: { id, status: 'published' },
        include: withAttribution,
      }),
      this.entitlements.forUser(auth.userId),
    ]);
    if (!c) throw AppException.notFound('Case not found.');
    return caseToStudent(c, { locked: EntitlementsService.caseLocked(ent, c) });
  }

  /** C3 — the Gold Standard, only after the user has submitted a report for this case (or admin). */
  async goldStandard(
    auth: AuthContext,
    id: string,
  ): Promise<GoldStandardResponse> {
    const c = await this.prisma.case.findUnique({
      where: { id },
      select: { goldStandard: true, status: true },
    });
    if (!c || (c.status !== 'published' && !isAdminRole(auth.role)))
      throw AppException.notFound('Case not found.');
    if (!isAdminRole(auth.role)) {
      const submitted = await this.prisma.report.findFirst({
        where: { userId: auth.userId, caseId: id },
        select: { id: true },
      });
      if (!submitted)
        throw AppException.forbidden(
          'Submit a report for this case to see the Gold Standard.',
        );
    }
    return c.goldStandard as unknown as GoldStandardResponse;
  }

  /** C4 — public attribution (name, post-nominals, designation) for faculty members. */
  async publicMembers(ids: string[]): Promise<AttributionDto[]> {
    if (!ids.length) return [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids.slice(0, 50) }, role: { not: 'student' } },
      select: attributionSelect,
    });
    return users.map((u) => toAttribution(u)!);
  }
}
