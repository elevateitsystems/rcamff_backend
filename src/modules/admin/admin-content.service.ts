import { Injectable } from '@nestjs/common';
import { ContentStatus, Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { REPORT_DOMAINS, slugify } from '../content/content.constants';
import {
  articleInputToData,
  articleToAdmin,
  caseInputToData,
  caseToAdmin,
  glossaryInputToData,
  glossaryToAdmin,
  testimonialInputToData,
  testimonialToAdmin,
  toolkitInputToData,
  toolkitToAdmin,
} from '../content/content.mappers';
import type { AdminCaseDto, CaseInputDto } from '../content/dto/case.dto';
import type {
  AdminGlossaryTermDto,
  AdminKbArticleDto,
  AdminTestimonialDto,
  AdminToolkitResourceDto,
  GlossaryTermInputDto,
  KbArticleInputDto,
  TestimonialInputDto,
  ToolkitResourceInputDto,
} from '../content/dto/learning-content.dto';
import type { AdminListQuery } from './dto/admin-content.dto';

const ci = (q: string) => ({ contains: q, mode: 'insensitive' as const });

const isUnique = (e: unknown, field?: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError &&
  e.code === 'P2002' &&
  (!field || String(e.meta?.target ?? '').includes(field));

const isMissing = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025';

/**
 * Admin content management (M1–M6) for cases, Knowledge Base articles, glossary terms,
 * toolkit resources and testimonials. Ids/slugs are generated from the title when the
 * client does not send one, and never change afterwards.
 */
@Injectable()
export class AdminContentService {
  constructor(private readonly prisma: PrismaService) {}

  /** slugify(title), with a short random suffix when taken. */
  async uniqueId(
    base: string,
    taken: (id: string) => Promise<boolean>,
  ): Promise<string> {
    const root = slugify(base);
    if (!(await taken(root))) return root;
    for (let i = 0; i < 5; i++) {
      const id = `${root.slice(0, 53)}-${randomBytes(3).toString('hex')}`;
      if (!(await taken(id))) return id;
    }
    throw AppException.conflict(
      ErrorCode.CONFLICT,
      'Could not generate a unique id. Please choose one.',
    );
  }

  private notFound(what: string) {
    return AppException.notFound(`${what} not found.`);
  }

  // ───────────────────────── Cases ─────────────────────────

  private async checkCase(dto: CaseInputDto) {
    const total = REPORT_DOMAINS.reduce(
      (sum, d) => sum + dto.rubric[d].maxPoints,
      0,
    );
    if (total !== 100)
      throw AppException.badRequest(
        `Rubric points must total 100 (currently ${total}).`,
        { rubric: `Rubric points must total 100 (currently ${total}).` },
      );

    const { contributorId, reviewerId } = dto;
    if (contributorId && reviewerId && contributorId === reviewerId)
      throw AppException.badRequest(
        'Contributor and reviewer must be different members — the review has to be independent.',
        {
          reviewerId:
            'Contributor and reviewer must be different members — the review has to be independent.',
        },
      );
    const ids = [contributorId, reviewerId].filter((x): x is string => !!x);
    if (ids.length) {
      const faculty = await this.prisma.user.findMany({
        where: { id: { in: ids }, role: { not: 'student' } },
        select: { id: true },
      });
      const ok = new Set(faculty.map((f) => f.id));
      for (const [field, id] of [
        ['contributorId', contributorId],
        ['reviewerId', reviewerId],
      ] as const)
        if (id && !ok.has(id))
          throw AppException.badRequest(
            'Choose a faculty member (not a student).',
            { [field]: 'Choose a faculty member (not a student).' },
          );
    }
  }

  private caseConflict(e: unknown): never {
    if (isUnique(e, 'code'))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'Another case already uses this case code.',
      );
    if (isUnique(e, 'id'))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'Another case already uses this id.',
      );
    throw e;
  }

  async listCases(query: AdminListQuery): Promise<AdminCaseDto[]> {
    const rows = await this.prisma.case.findMany({
      where: {
        status: query.status,
        ...(query.q
          ? { OR: [{ title: ci(query.q) }, { code: ci(query.q) }] }
          : {}),
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(caseToAdmin);
  }

  async getCase(id: string): Promise<AdminCaseDto> {
    const c = await this.prisma.case.findUnique({ where: { id } });
    if (!c) throw this.notFound('Case');
    return caseToAdmin(c);
  }

  async createCase(dto: CaseInputDto, adminId: string): Promise<AdminCaseDto> {
    await this.checkCase(dto);
    const id =
      dto.id ??
      (await this.uniqueId(
        dto.title,
        async (x) => !!(await this.prisma.case.count({ where: { id: x } })),
      ));
    const last = await this.prisma.case.aggregate({ _max: { position: true } });
    try {
      const c = await this.prisma.case.create({
        data: {
          id,
          ...caseInputToData(dto),
          status: dto.status ?? 'published',
          position: (last._max.position ?? 0) + 1,
          updatedById: adminId,
        },
      });
      return caseToAdmin(c);
    } catch (e) {
      this.caseConflict(e);
    }
  }

  async updateCase(
    id: string,
    dto: CaseInputDto,
    adminId: string,
  ): Promise<AdminCaseDto> {
    if (dto.id && dto.id !== id)
      throw AppException.badRequest("A case's id cannot be changed.", {
        id: "A case's id cannot be changed.",
      });
    await this.checkCase(dto);
    try {
      const c = await this.prisma.case.update({
        where: { id },
        data: {
          ...caseInputToData(dto),
          ...(dto.status ? { status: dto.status } : {}),
          updatedById: adminId,
        },
      });
      return caseToAdmin(c);
    } catch (e) {
      if (isMissing(e)) throw this.notFound('Case');
      this.caseConflict(e);
    }
  }

  async setCaseStatus(id: string, status: ContentStatus, adminId: string) {
    return caseToAdmin(
      await this.prisma.case
        .update({ where: { id }, data: { status, updatedById: adminId } })
        .catch((e) => {
          throw isMissing(e) ? this.notFound('Case') : e;
        }),
    );
  }

  /** Reports keep their own snapshot, so deleting a case never loses student work. */
  async deleteCase(id: string): Promise<void> {
    const active = await this.prisma.examAttempt.count({
      where: { caseId: id, status: 'active' },
    });
    if (active)
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'This case has Examiner attempts in progress. Unpublish it now and delete it once they finish.',
      );
    const { count } = await this.prisma.case.deleteMany({ where: { id } });
    if (!count) throw this.notFound('Case');
  }

  // ───────────────────────── Knowledge Base articles ─────────────────────────

  private articleConflict(e: unknown): never {
    if (isUnique(e, 'kb_id') || isUnique(e, 'kbId'))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'Another article already uses this KB ID.',
      );
    if (isUnique(e, 'slug'))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'Another article already uses this slug.',
      );
    throw e;
  }

  async listArticles(query: AdminListQuery): Promise<AdminKbArticleDto[]> {
    const rows = await this.prisma.kbArticle.findMany({
      where: {
        status: query.status,
        ...(query.q
          ? { OR: [{ title: ci(query.q) }, { kbId: ci(query.q) }] }
          : {}),
      },
      orderBy: { kbId: 'asc' },
    });
    return rows.map(articleToAdmin);
  }

  async getArticle(slug: string): Promise<AdminKbArticleDto> {
    const a = await this.prisma.kbArticle.findUnique({ where: { slug } });
    if (!a) throw this.notFound('Article');
    return articleToAdmin(a);
  }

  async createArticle(
    dto: KbArticleInputDto,
    adminId: string,
  ): Promise<AdminKbArticleDto> {
    const slug =
      dto.slug ??
      (await this.uniqueId(
        dto.title,
        async (x) =>
          !!(await this.prisma.kbArticle.count({ where: { slug: x } })),
      ));
    try {
      const a = await this.prisma.kbArticle.create({
        data: {
          slug,
          ...articleInputToData(dto),
          status: dto.status ?? 'published',
          updatedById: adminId,
        },
      });
      return articleToAdmin(a);
    } catch (e) {
      this.articleConflict(e);
    }
  }

  /** The slug is the URL id; the KB ID is permanent (it links spreadsheet imports). */
  async updateArticle(
    slug: string,
    dto: KbArticleInputDto,
    adminId: string,
  ): Promise<AdminKbArticleDto> {
    const current = await this.prisma.kbArticle.findUnique({
      where: { slug },
      select: { kbId: true },
    });
    if (!current) throw this.notFound('Article');
    if (dto.kbId !== current.kbId)
      throw AppException.badRequest('The KB ID cannot be changed.', {
        kbId: 'The KB ID cannot be changed.',
      });
    if (dto.slug && dto.slug !== slug)
      throw AppException.badRequest("An article's slug cannot be changed.", {
        slug: "An article's slug cannot be changed.",
      });
    try {
      const a = await this.prisma.kbArticle.update({
        where: { slug },
        data: {
          ...articleInputToData(dto),
          ...(dto.status ? { status: dto.status } : {}),
          updatedById: adminId,
        },
      });
      return articleToAdmin(a);
    } catch (e) {
      if (isMissing(e)) throw this.notFound('Article');
      this.articleConflict(e);
    }
  }

  async setArticleStatus(slug: string, status: ContentStatus, adminId: string) {
    return articleToAdmin(
      await this.prisma.kbArticle
        .update({ where: { slug }, data: { status, updatedById: adminId } })
        .catch((e) => {
          throw isMissing(e) ? this.notFound('Article') : e;
        }),
    );
  }

  async deleteArticle(slug: string): Promise<void> {
    const { count } = await this.prisma.kbArticle.deleteMany({
      where: { slug },
    });
    if (!count) throw this.notFound('Article');
  }

  // ───────────────────────── Glossary ─────────────────────────

  private termConflict(e: unknown): never {
    if (isUnique(e, 'term'))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'This term is already in the glossary.',
      );
    if (isUnique(e, 'slug'))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'Another term already uses this slug.',
      );
    throw e;
  }

  async listTerms(query: AdminListQuery): Promise<AdminGlossaryTermDto[]> {
    const rows = await this.prisma.glossaryTerm.findMany({
      where: {
        status: query.status,
        ...(query.q ? { term: ci(query.q) } : {}),
      },
      orderBy: { termKey: 'asc' },
    });
    return rows.map(glossaryToAdmin);
  }

  async getTerm(slug: string): Promise<AdminGlossaryTermDto> {
    const g = await this.prisma.glossaryTerm.findUnique({ where: { slug } });
    if (!g) throw this.notFound('Term');
    return glossaryToAdmin(g);
  }

  async createTerm(dto: GlossaryTermInputDto, adminId: string) {
    const slug =
      dto.slug ??
      (await this.uniqueId(
        dto.term,
        async (x) =>
          !!(await this.prisma.glossaryTerm.count({ where: { slug: x } })),
      ));
    try {
      return glossaryToAdmin(
        await this.prisma.glossaryTerm.create({
          data: {
            slug,
            ...glossaryInputToData(dto),
            status: dto.status ?? 'published',
            updatedById: adminId,
          },
        }),
      );
    } catch (e) {
      this.termConflict(e);
    }
  }

  async updateTerm(slug: string, dto: GlossaryTermInputDto, adminId: string) {
    if (dto.slug && dto.slug !== slug)
      throw AppException.badRequest("A term's slug cannot be changed.", {
        slug: "A term's slug cannot be changed.",
      });
    try {
      return glossaryToAdmin(
        await this.prisma.glossaryTerm.update({
          where: { slug },
          data: {
            ...glossaryInputToData(dto),
            ...(dto.status ? { status: dto.status } : {}),
            updatedById: adminId,
          },
        }),
      );
    } catch (e) {
      if (isMissing(e)) throw this.notFound('Term');
      this.termConflict(e);
    }
  }

  async setTermStatus(slug: string, status: ContentStatus, adminId: string) {
    return glossaryToAdmin(
      await this.prisma.glossaryTerm
        .update({ where: { slug }, data: { status, updatedById: adminId } })
        .catch((e) => {
          throw isMissing(e) ? this.notFound('Term') : e;
        }),
    );
  }

  async deleteTerm(slug: string): Promise<void> {
    const { count } = await this.prisma.glossaryTerm.deleteMany({
      where: { slug },
    });
    if (!count) throw this.notFound('Term');
  }

  // ───────────────────────── Toolkit ─────────────────────────

  private toolkitConflict(e: unknown): never {
    if (isUnique(e, 'title'))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'Another resource already uses this title.',
      );
    if (isUnique(e, 'id'))
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'Another resource already uses this id.',
      );
    throw e;
  }

  async listToolkit(query: AdminListQuery): Promise<AdminToolkitResourceDto[]> {
    const rows = await this.prisma.toolkitResource.findMany({
      where: {
        status: query.status,
        ...(query.q ? { title: ci(query.q) } : {}),
      },
      orderBy: [{ category: 'asc' }, { titleKey: 'asc' }],
    });
    return rows.map(toolkitToAdmin);
  }

  async getToolkit(id: string): Promise<AdminToolkitResourceDto> {
    const t = await this.prisma.toolkitResource.findUnique({ where: { id } });
    if (!t) throw this.notFound('Resource');
    return toolkitToAdmin(t);
  }

  async createToolkit(dto: ToolkitResourceInputDto, adminId: string) {
    const id =
      dto.id ??
      (await this.uniqueId(
        dto.title,
        async (x) =>
          !!(await this.prisma.toolkitResource.count({ where: { id: x } })),
      ));
    try {
      return toolkitToAdmin(
        await this.prisma.toolkitResource.create({
          data: {
            id,
            ...toolkitInputToData(dto),
            status: dto.status ?? 'published',
            updatedById: adminId,
          },
        }),
      );
    } catch (e) {
      this.toolkitConflict(e);
    }
  }

  async updateToolkit(
    id: string,
    dto: ToolkitResourceInputDto,
    adminId: string,
  ) {
    if (dto.id && dto.id !== id)
      throw AppException.badRequest("A resource's id cannot be changed.", {
        id: "A resource's id cannot be changed.",
      });
    try {
      return toolkitToAdmin(
        await this.prisma.toolkitResource.update({
          where: { id },
          data: {
            ...toolkitInputToData(dto),
            ...(dto.status ? { status: dto.status } : {}),
            updatedById: adminId,
          },
        }),
      );
    } catch (e) {
      if (isMissing(e)) throw this.notFound('Resource');
      this.toolkitConflict(e);
    }
  }

  async setToolkitStatus(id: string, status: ContentStatus, adminId: string) {
    return toolkitToAdmin(
      await this.prisma.toolkitResource
        .update({ where: { id }, data: { status, updatedById: adminId } })
        .catch((e) => {
          throw isMissing(e) ? this.notFound('Resource') : e;
        }),
    );
  }

  async deleteToolkit(id: string): Promise<void> {
    const { count } = await this.prisma.toolkitResource.deleteMany({
      where: { id },
    });
    if (!count) throw this.notFound('Resource');
  }

  // ───────────────────────── Testimonials ─────────────────────────

  async listTestimonials(
    query: AdminListQuery,
  ): Promise<AdminTestimonialDto[]> {
    const rows = await this.prisma.testimonial.findMany({
      where: {
        status: query.status,
        ...(query.q
          ? { OR: [{ quote: ci(query.q) }, { name: ci(query.q) }] }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(testimonialToAdmin);
  }

  async getTestimonial(id: string): Promise<AdminTestimonialDto> {
    const t = await this.prisma.testimonial.findUnique({ where: { id } });
    if (!t) throw this.notFound('Testimonial');
    return testimonialToAdmin(t);
  }

  async createTestimonial(dto: TestimonialInputDto, adminId: string) {
    const id =
      dto.id ??
      (await this.uniqueId(
        `${dto.name}-${randomBytes(2).toString('hex')}`,
        async (x) =>
          !!(await this.prisma.testimonial.count({ where: { id: x } })),
      ));
    try {
      return testimonialToAdmin(
        await this.prisma.testimonial.create({
          data: {
            id,
            ...testimonialInputToData(dto),
            status: dto.status ?? 'draft',
            updatedById: adminId,
          },
        }),
      );
    } catch (e) {
      if (isUnique(e))
        throw AppException.conflict(
          ErrorCode.CONFLICT,
          'Another testimonial already uses this id.',
        );
      throw e;
    }
  }

  async updateTestimonial(
    id: string,
    dto: TestimonialInputDto,
    adminId: string,
  ) {
    if (dto.id && dto.id !== id)
      throw AppException.badRequest("A testimonial's id cannot be changed.", {
        id: "A testimonial's id cannot be changed.",
      });
    return testimonialToAdmin(
      await this.prisma.testimonial
        .update({
          where: { id },
          data: {
            ...testimonialInputToData(dto),
            ...(dto.status ? { status: dto.status } : {}),
            updatedById: adminId,
          },
        })
        .catch((e) => {
          throw isMissing(e) ? this.notFound('Testimonial') : e;
        }),
    );
  }

  async setTestimonialStatus(
    id: string,
    status: ContentStatus,
    adminId: string,
  ) {
    return testimonialToAdmin(
      await this.prisma.testimonial
        .update({ where: { id }, data: { status, updatedById: adminId } })
        .catch((e) => {
          throw isMissing(e) ? this.notFound('Testimonial') : e;
        }),
    );
  }

  async deleteTestimonial(id: string): Promise<void> {
    const { count } = await this.prisma.testimonial.deleteMany({
      where: { id },
    });
    if (!count) throw this.notFound('Testimonial');
  }
}
