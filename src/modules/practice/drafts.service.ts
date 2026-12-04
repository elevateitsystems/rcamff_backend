import { Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { EntitlementsService } from '../billing/entitlements.service';
import type {
  CreateDraftDto,
  DraftView,
  UpdateDraftDto,
} from './dto/practice.dto';
import { cleanSections, hasText, json, toDraftView } from './practice.mappers';

/** Generous cap so autosave can never be used to fill the database. */
const MAX_DRAFTS_PER_USER = 200;

@Injectable()
export class DraftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async list(userId: string, caseId?: string): Promise<DraftView[]> {
    const drafts = await this.prisma.coachDraft.findMany({
      where: { userId, ...(caseId ? { caseId } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: MAX_DRAFTS_PER_USER,
    });
    return drafts.map(toDraftView);
  }

  async create(userId: string, dto: CreateDraftDto): Promise<DraftView> {
    const sections = cleanSections(dto.sections);
    if (!hasText(sections))
      throw AppException.badRequest(
        'Write at least one section before saving a draft.',
      );

    const [c, ent, count] = await Promise.all([
      this.prisma.case.findFirst({
        where: { id: dto.caseId, status: 'published' },
        select: { id: true, access: true, modes: true },
      }),
      this.entitlements.forUser(userId),
      this.prisma.coachDraft.count({ where: { userId } }),
    ]);
    if (!c) throw AppException.notFound('Case not found.');
    if (!c.modes.includes('coach'))
      throw AppException.blocked(
        ErrorCode.CASE_LOCKED,
        "Coach Mode isn't available for this case.",
      );
    if (EntitlementsService.caseLocked(ent, c))
      throw new AppException(
        403,
        ErrorCode.CASE_LOCKED,
        'This case is part of the full library. Choose a pass to unlock it.',
      );
    if (count >= MAX_DRAFTS_PER_USER)
      throw AppException.blocked(
        ErrorCode.CONFLICT,
        'You have too many saved drafts. Delete some before starting another.',
      );

    const draft = await this.prisma.coachDraft.create({
      data: { userId, caseId: c.id, sections: json(sections) },
    });
    return toDraftView(draft);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateDraftDto,
  ): Promise<DraftView> {
    const sections = cleanSections(dto.sections);
    const { count } = await this.prisma.coachDraft.updateMany({
      where: { id, userId },
      data: { sections: json(sections) },
    });
    if (!count) throw AppException.notFound('Draft not found.');
    return toDraftView(
      await this.prisma.coachDraft.findUniqueOrThrow({ where: { id } }),
    );
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.coachDraft.deleteMany({
      where: { id, userId },
    });
    if (!count) throw AppException.notFound('Draft not found.');
  }
}
