import { Injectable } from '@nestjs/common';
import type { LearningKind, SavedKind } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { PrismaService } from '../../prisma/prisma.service';
import type { LearningStateResponse } from './dto/learning.dto';

const MAX_EVENTS = 30;

@Injectable()
export class LearningService {
  constructor(private readonly prisma: PrismaService) {}

  async state(userId: string): Promise<LearningStateResponse> {
    const [saved, events] = await Promise.all([
      this.prisma.savedItem.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.learningEvent.findMany({
        where: { userId },
        orderBy: { at: 'desc' },
        take: MAX_EVENTS,
      }),
    ]);
    return {
      savedArticles: saved
        .filter((s) => s.kind === 'article')
        .map((s) => s.ref),
      savedGlossary: saved
        .filter((s) => s.kind === 'glossary')
        .map((s) => s.ref),
      activity: events.map((e) => ({
        kind: e.kind,
        ref: e.ref,
        label: e.label,
        at: e.at.toISOString(),
      })),
    };
  }

  /** Only published items can be saved, so the list never points at hidden content. */
  async setSaved(userId: string, kind: SavedKind, ref: string, saved: boolean) {
    if (saved) {
      const exists =
        kind === 'article'
          ? await this.prisma.kbArticle.count({
              where: { slug: ref, status: 'published' },
            })
          : await this.prisma.glossaryTerm.count({
              where: { slug: ref, status: 'published' },
            });
      if (!exists)
        throw AppException.notFound(
          kind === 'article' ? 'Article not found.' : 'Term not found.',
        );
      await this.prisma.savedItem.upsert({
        where: { userId_kind_ref: { userId, kind, ref } },
        create: { userId, kind, ref },
        update: {},
      });
    } else {
      await this.prisma.savedItem.deleteMany({ where: { userId, kind, ref } });
    }
    return { saved };
  }

  /** BUSINESS_LOGIC §13: no repeat of the latest event; older duplicates move to the top; cap 30. */
  async record(
    userId: string,
    event: { kind: LearningKind; ref: string; label: string },
  ) {
    await this.prisma.$transaction(async (tx) => {
      const latest = await tx.learningEvent.findFirst({
        where: { userId },
        orderBy: { at: 'desc' },
        select: { kind: true, ref: true },
      });
      if (latest?.kind === event.kind && latest.ref === event.ref) return;
      await tx.learningEvent.deleteMany({
        where: { userId, kind: event.kind, ref: event.ref },
      });
      await tx.learningEvent.create({ data: { userId, ...event } });
      const overflow = await tx.learningEvent.findMany({
        where: { userId },
        orderBy: { at: 'desc' },
        skip: MAX_EVENTS,
        select: { id: true },
      });
      if (overflow.length)
        await tx.learningEvent.deleteMany({
          where: { id: { in: overflow.map((o) => o.id) } },
        });
    });
  }
}
