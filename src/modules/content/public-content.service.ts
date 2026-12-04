import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import type { AppConfig } from '../../config/app-config';
import { MailService } from '../../mail/mail.service';
import { emailLayout, escapeHtml } from '../../mail/templates/layout';
import { PrismaService } from '../../prisma/prisma.service';
import { LearningService } from '../learning/learning.service';
import {
  articleToPublic,
  glossaryToAdmin,
  testimonialToAdmin,
  toolkitToAdmin,
  withoutAdminFields,
} from './content.mappers';
import type { SupportMessageDto } from './dto/support.dto';

const PUBLISHED = { status: 'published' } as const;
const ORDER = [{ position: 'asc' as const }, { createdAt: 'asc' as const }];

export interface KbFilters {
  q?: string;
  category?: string;
  region?: string;
  type?: string;
}

@Injectable()
export class PublicContentService {
  private readonly logger = new Logger(PublicContentService.name);
  private readonly clientOrigin: string;
  private readonly supportEmail?: string;
  private readonly appName: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly learning: LearningService,
    private readonly mail: MailService,
    @Inject(ConfigService) config: AppConfig,
  ) {
    this.clientOrigin = new URL(
      config.get('CLIENT_APP_URL', { infer: true }),
    ).origin;
    this.supportEmail = config.get('SUPPORT_EMAIL', { infer: true });
    this.appName = config.get('APP_NAME', { infer: true });
  }

  /** K1 — published articles. Filters are optional (the frontend searches client-side). */
  async articles(f: KbFilters) {
    const q = f.q?.trim().slice(0, 100);
    const where: Prisma.KbArticleWhereInput = {
      ...PUBLISHED,
      ...(f.category
        ? { category: { equals: f.category, mode: 'insensitive' } }
        : {}),
      ...(f.region ? { region: f.region } : {}),
      ...(f.type ? { knowledgeType: f.type } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' } },
              { kbId: { contains: q, mode: 'insensitive' } },
              { summary: { contains: q, mode: 'insensitive' } },
              { keywords: { has: q.toLowerCase() } },
            ],
          }
        : {}),
    };
    const rows = await this.prisma.kbArticle.findMany({
      where,
      orderBy: ORDER,
    });
    return rows.map(articleToPublic);
  }

  /** K2 — by slug, or by KB ID (e.g. KB-AGE-012). */
  async article(slugOrKbId: string) {
    const row = await this.prisma.kbArticle.findFirst({
      where: {
        ...PUBLISHED,
        OR: [
          { slug: slugOrKbId },
          { kbId: { equals: slugOrKbId, mode: 'insensitive' } },
        ],
      },
    });
    if (!row) throw AppException.notFound('Article not found.');
    return articleToPublic(row);
  }

  async glossary() {
    const rows = await this.prisma.glossaryTerm.findMany({
      where: PUBLISHED,
      orderBy: [{ term: 'asc' }],
    });
    return rows.map((r) => withoutAdminFields(glossaryToAdmin(r)));
  }

  async term(slug: string) {
    const row = await this.prisma.glossaryTerm.findFirst({
      where: { ...PUBLISHED, slug },
    });
    if (!row) throw AppException.notFound('Term not found.');
    return withoutAdminFields(glossaryToAdmin(row));
  }

  async toolkit() {
    const rows = await this.prisma.toolkitResource.findMany({
      where: PUBLISHED,
      orderBy: ORDER,
    });
    return rows.map((r) => withoutAdminFields(toolkitToAdmin(r)));
  }

  /** T2 — where to send the browser for a ready PDF; records the download for signed-in users. */
  async toolkitDownload(id: string, userId?: string): Promise<string> {
    const row = await this.prisma.toolkitResource.findFirst({
      where: { ...PUBLISHED, id },
    });
    if (!row) throw AppException.notFound('Resource not found.');
    if (row.pdfStatus !== 'ready')
      throw AppException.notFound(
        'This checklist is not available to download yet.',
      );
    if (userId)
      await this.learning.record(userId, {
        kind: 'toolkit',
        ref: row.id,
        label: row.title,
      });
    return row.pdf.startsWith('/') ? `${this.clientOrigin}${row.pdf}` : row.pdf;
  }

  async testimonials() {
    const rows = await this.prisma.testimonial.findMany({
      where: PUBLISHED,
      orderBy: ORDER,
    });
    return rows.map((r) => withoutAdminFields(testimonialToAdmin(r)));
  }

  /** S2 — stored, and forwarded to SUPPORT_EMAIL when configured. */
  async contact(
    dto: SupportMessageDto,
    meta: { userId?: string; ip?: string },
  ) {
    const msg = await this.prisma.supportMessage.create({
      data: { ...dto, userId: meta.userId, ip: meta.ip?.slice(0, 64) },
    });
    if (this.supportEmail) {
      try {
        const rows = `<p><strong>From:</strong> ${escapeHtml(dto.name)} &lt;${escapeHtml(dto.email)}&gt;<br><strong>Topic:</strong> ${escapeHtml(dto.topic)}<br><strong>Signed in:</strong> ${meta.userId ? 'yes' : 'no'}</p>`;
        await this.mail.send({
          to: this.supportEmail,
          replyTo: dto.email,
          subject: `[Support] ${dto.topic} — ${dto.name}`,
          html: emailLayout(
            this.appName,
            `${rows}<p style="white-space:pre-wrap">${escapeHtml(dto.message)}</p>`,
          ),
          text: `From: ${dto.name} <${dto.email}>\nTopic: ${dto.topic}\nSigned in: ${meta.userId ? 'yes' : 'no'}\n\n${dto.message}`,
        });
      } catch (e) {
        this.logger.warn(
          `support email not queued for ${msg.id}: ${(e as Error).message}`,
        );
      }
    }
    return { ok: true };
  }
}
