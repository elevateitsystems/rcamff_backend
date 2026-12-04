/**
 * Seeds pricing defaults, faculty members and the (dummy, for testing) content library.
 *
 *   yarn db:seed            # creates anything missing; never overwrites existing rows
 *   yarn db:seed --force    # also overwrites seeded content items with the seed files
 *
 * Content lives in prisma/seed-data/*.json (exported from the frontend's demo content).
 * Every item is validated with the same rules as the admin API before it is written.
 */
import 'reflect-metadata';
import { PrismaClient, type PlanId } from '@prisma/client';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validateSync } from 'class-validator';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  DEFAULT_PLANS,
  DEFAULT_PRODUCTS,
  PRODUCT_IDS,
} from '../modules/catalog/pricing.defaults';
import { CaseInputDto } from '../modules/content/dto/case.dto';
import {
  GlossaryTermInputDto,
  KbArticleInputDto,
  TestimonialInputDto,
  ToolkitResourceInputDto,
} from '../modules/content/dto/learning-content.dto';
import {
  articleInputToData,
  caseInputToData,
  glossaryInputToData,
  testimonialInputToData,
  toolkitInputToData,
} from '../modules/content/content.mappers';

const force = process.argv.includes('--force');
const dataDir = join(process.cwd(), 'prisma', 'seed-data');
const load = (name: string): Record<string, unknown>[] =>
  JSON.parse(readFileSync(join(dataDir, `${name}.json`), 'utf8')) as Record<
    string,
    unknown
  >[];

function check<T extends object>(
  cls: ClassConstructor<T>,
  raw: Record<string, unknown>,
  label: string,
): T {
  const dto = plainToInstance(cls, raw);
  const errors = validateSync(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length) {
    const detail = errors
      .map(
        (e) => `${e.property}: ${JSON.stringify(e.constraints ?? e.children)}`,
      )
      .join('; ');
    throw new Error(`Seed item ${label} is invalid — ${detail}`);
  }
  return dto;
}

async function main() {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* variables may come from the real environment */
  }
  const prisma = new PrismaClient();
  const counts: Record<string, number> = {};
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);

  try {
    // Pricing
    for (const [id, p] of Object.entries(DEFAULT_PLANS)) {
      await prisma.plan.upsert({
        where: { id: id as PlanId },
        create: { id: id as PlanId, ...p },
        update: {},
      });
      bump('plans');
    }
    for (const [position, id] of PRODUCT_IDS.entries()) {
      await prisma.product.upsert({
        where: { id },
        create: { id, position, ...DEFAULT_PRODUCTS[id] },
        update: {},
      });
      bump('products');
    }

    // Faculty (credited on cases; no password — they cannot sign in)
    for (const f of load('faculty')) {
      const email = String(f.email).toLowerCase();
      const data = {
        name: String(f.name),
        role: f.role === 'admin' ? ('admin' as const) : ('educator' as const),
        credentials: (f.credentials as string) ?? null,
        designation: (f.designation as string) ?? null,
        founding: Boolean(f.founding),
      };
      const existing = await prisma.user.findFirst({
        where: { OR: [{ id: String(f.id) }, { email }] },
        select: { id: true },
      });
      if (!existing)
        await prisma.user.create({
          data: {
            id: String(f.id),
            email,
            createdAt: new Date(String(f.joinedAt)),
            ...data,
          },
        });
      else if (force)
        await prisma.user.update({ where: { id: existing.id }, data });
      bump('faculty');
    }

    // Content
    for (const [position, raw] of load('cases').entries()) {
      const dto = check(CaseInputDto, raw, `case ${String(raw.id)}`);
      const data = {
        ...caseInputToData(dto),
        status: dto.status ?? 'published',
        position,
      };
      await prisma.case.upsert({
        where: { id: dto.id! },
        create: { id: dto.id!, ...data },
        update: force ? data : {},
      });
      bump('cases');
    }
    for (const [position, raw] of load('kb-articles').entries()) {
      const dto = check(KbArticleInputDto, raw, `article ${String(raw.kbId)}`);
      const data = {
        ...articleInputToData(dto),
        slug: dto.slug!,
        status: dto.status ?? 'published',
        position,
      };
      await prisma.kbArticle.upsert({
        where: { kbId: dto.kbId },
        create: data,
        update: force ? data : {},
      });
      bump('articles');
    }
    for (const [position, raw] of load('glossary').entries()) {
      const dto = check(GlossaryTermInputDto, raw, `term ${String(raw.slug)}`);
      const data = {
        ...glossaryInputToData(dto),
        status: dto.status ?? 'published',
        position,
      };
      await prisma.glossaryTerm.upsert({
        where: { slug: dto.slug! },
        create: { slug: dto.slug!, ...data },
        update: force ? data : {},
      });
      bump('glossary');
    }
    for (const [position, raw] of load('toolkit').entries()) {
      const dto = check(
        ToolkitResourceInputDto,
        raw,
        `toolkit ${String(raw.id)}`,
      );
      const data = {
        ...toolkitInputToData(dto),
        status: dto.status ?? 'published',
        position,
      };
      await prisma.toolkitResource.upsert({
        where: { id: dto.id! },
        create: { id: dto.id!, ...data },
        update: force ? data : {},
      });
      bump('toolkit');
    }
    for (const [position, raw] of load('testimonials').entries()) {
      const dto = check(
        TestimonialInputDto,
        raw,
        `testimonial ${String(raw.id)}`,
      );
      const data = {
        ...testimonialInputToData(dto),
        status: dto.status ?? 'draft',
        position,
      };
      await prisma.testimonial.upsert({
        where: { id: dto.id! },
        create: { id: dto.id!, ...data },
        update: force ? data : {},
      });
      bump('testimonials');
    }

    console.log(`Seed complete${force ? ' (forced)' : ''}:`, counts);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
