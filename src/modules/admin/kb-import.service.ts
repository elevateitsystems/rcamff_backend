import { Injectable } from '@nestjs/common';
import type { KbArticle, Prisma } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import {
  EXAM_RELEVANCE,
  KB_REGIONS,
  KNOWLEDGE_TYPES,
} from '../content/content.constants';
import { MEDIA_URL } from '../content/dto/case.dto';
import { AdminContentService } from './admin-content.service';
import { CsvError, parseCsv } from './csv';
import type {
  ImportChange,
  ImportPreview,
  ImportResult,
  ImportRow,
  LastImport,
} from './dto/admin-import.dto';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 2000;
/** A preview must be applied within a day; after that the file is uploaded again. */
const PREVIEW_TTL_MS = 24 * 3_600_000;

type Field =
  | 'kbId'
  | 'title'
  | 'cardTitle'
  | 'category'
  | 'subcategory'
  | 'region'
  | 'knowledgeType'
  | 'examRelevance'
  | 'readTime'
  | 'summary'
  | 'description'
  | 'learningObjective'
  | 'coreConcept'
  | 'keywords'
  | 'keyTerms'
  | 'image'
  | 'imageAlt';

/** Column heading (case/spacing-insensitive) → field, label, limits. */
const COLUMNS: Record<
  string,
  { field: Field; label: string; max: number; list?: { items: number } }
> = {
  kbid: { field: 'kbId', label: 'KB ID', max: 30 },
  title: { field: 'title', label: 'Title', max: 200 },
  cardtitle: { field: 'cardTitle', label: 'Card title', max: 200 },
  category: { field: 'category', label: 'Category', max: 80 },
  subcategory: { field: 'subcategory', label: 'Subcategory', max: 80 },
  region: { field: 'region', label: 'Region', max: 40 },
  knowledgetype: { field: 'knowledgeType', label: 'Knowledge type', max: 40 },
  examrelevance: { field: 'examRelevance', label: 'Exam relevance', max: 20 },
  readtime: { field: 'readTime', label: 'Read time', max: 30 },
  summary: { field: 'summary', label: 'Summary', max: 1000 },
  description: { field: 'description', label: 'Description', max: 3000 },
  learningobjective: {
    field: 'learningObjective',
    label: 'Learning objective',
    max: 500,
    list: { items: 20 },
  },
  learningobjectives: {
    field: 'learningObjective',
    label: 'Learning objective',
    max: 500,
    list: { items: 20 },
  },
  coreconcept: { field: 'coreConcept', label: 'Core concept', max: 5000 },
  keywords: {
    field: 'keywords',
    label: 'Keywords',
    max: 80,
    list: { items: 50 },
  },
  keyterms: {
    field: 'keyTerms',
    label: 'Key terms',
    max: 120,
    list: { items: 50 },
  },
  image: { field: 'image', label: 'Image', max: 500 },
  imagealt: { field: 'imageAlt', label: 'Image alt text', max: 300 },
};

const REQUIRED_FOR_NEW: Field[] = [
  'kbId',
  'title',
  'category',
  'region',
  'knowledgeType',
  'examRelevance',
  'summary',
  'learningObjective',
];

const ENUMS: Partial<Record<Field, readonly string[]>> = {
  region: KB_REGIONS,
  knowledgeType: KNOWLEDGE_TYPES,
  examRelevance: EXAM_RELEVANCE,
};

type RowData = Partial<Record<Field, string | string[]>>;
type StoredRow = ImportRow & { data?: RowData };

const normKey = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '');
/** Lists: one per line, or separated by ";" (also "," for keywords/key terms). */
const splitList = (v: string, commas: boolean) =>
  v
    .split(commas ? /[\n;,]/ : /[\n;]/)
    .map((s) => s.trim())
    .filter(Boolean);
const show = (v: unknown) =>
  Array.isArray(v) ? v.join('; ') : String(v ?? '');
const same = (a: unknown, b: unknown) => show(a) === show(b);

@Injectable()
export class KbImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: AdminContentService,
  ) {}

  /** I1 — parse and compare with the Knowledge Base. */
  async analyse(
    file: { buffer: Buffer; originalname: string } | undefined,
    adminId: string,
  ): Promise<ImportPreview> {
    if (!file?.buffer?.length)
      throw AppException.badRequest('Choose a CSV file to import.', {
        file: 'Choose a CSV file to import.',
      });
    const fileName = (file.originalname || 'import.csv')
      .replace(/[^\w .()-]/g, '_')
      .slice(0, 200);
    const head = file.buffer.subarray(0, 4);
    if (head[0] === 0x50 && head[1] === 0x4b)
      // PK.. = xlsx (zip)
      throw AppException.badRequest(
        'Excel files are not supported yet. In Excel choose File → Save As → CSV UTF-8, then upload that file.',
        { file: 'Upload a .csv file.' },
      );
    if (head[0] === 0xd0 && head[1] === 0xcf)
      // legacy .xls
      throw AppException.badRequest('Upload a .csv file (CSV UTF-8).', {
        file: 'Upload a .csv file.',
      });

    let table: string[][];
    try {
      table = parseCsv(file.buffer.toString('utf8'), MAX_ROWS + 1);
    } catch (e) {
      const msg =
        e instanceof CsvError
          ? e.message
          : 'The file could not be read as CSV.';
      throw AppException.badRequest(msg, { file: msg });
    }
    if (table.length < 2)
      throw AppException.badRequest('The file has no rows to import.', {
        file: 'The file has no rows to import.',
      });

    const header = table[0].map((h) => h.trim());
    const mapping = header.map((h) => COLUMNS[normKey(h)] ?? null);
    if (!mapping.some((m) => m?.field === 'kbId'))
      throw AppException.badRequest('The file needs a "KB ID" column.', {
        file: 'The file needs a "KB ID" column.',
      });
    const columns = header.filter((_, i) => mapping[i]);

    const kbIds = table
      .slice(1)
      .map((r) => r[mapping.findIndex((m) => m?.field === 'kbId')]?.trim())
      .filter(Boolean);
    const existing = new Map(
      (
        await this.prisma.kbArticle.findMany({
          where: { kbId: { in: kbIds, mode: 'insensitive' } },
        })
      ).map((a) => [a.kbId.toUpperCase(), a]),
    );

    const seen = new Set<string>();
    const rows: StoredRow[] = table
      .slice(1)
      .map((cells, idx) =>
        this.analyseRow(idx + 2, cells, mapping, existing, seen),
      );

    const counts = {
      rows: rows.length,
      new: 0,
      update: 0,
      unchanged: 0,
      error: 0,
    };
    for (const r of rows) counts[r.status]++;

    const saved = await this.prisma.kbImport.create({
      data: {
        fileName,
        rows: rows as unknown as Prisma.InputJsonValue,
        counts,
        createdById: adminId,
      },
    });
    return {
      id: saved.id,
      fileName,
      columns,
      counts,
      rows: rows.map(({ data: _d, ...r }) => (void _d, r)),
    };
  }

  private analyseRow(
    rowNo: number,
    cells: string[],
    mapping: ((typeof COLUMNS)[string] | null)[],
    existing: Map<string, KbArticle>,
    seen: Set<string>,
  ): StoredRow {
    const data: RowData = {};
    let error: string | undefined;
    mapping.forEach((col, i) => {
      if (!col || error) return;
      const raw = (cells[i] ?? '').trim();
      if (!raw) return;
      if (col.list) {
        const items = splitList(raw, col.field !== 'learningObjective');
        if (
          items.length > col.list.items ||
          items.some((s) => s.length > col.max)
        )
          error = `${col.label}: too many items or an item is too long.`;
        data[col.field] = items;
        return;
      }
      if (raw.length > col.max)
        error = `${col.label} is too long (max ${col.max} characters).`;
      let value = raw;
      const allowed = ENUMS[col.field];
      if (allowed) {
        const match = allowed.find(
          (a) => a.toLowerCase() === raw.toLowerCase(),
        );
        if (!match)
          error = `${col.label} must be one of: ${allowed.join(', ')}.`;
        value = match ?? raw;
      }
      if (col.field === 'readTime' && /^\d{1,3}$/.test(raw))
        value = `${raw} min read`;
      if (col.field === 'kbId') {
        value = raw.toUpperCase();
        if (!/^[A-Z0-9-]+$/.test(value))
          error = 'KB ID may only contain letters, numbers and dashes.';
      }
      if (col.field === 'image' && !MEDIA_URL.test(raw))
        error = 'Image must be a URL or a site path.';
      data[col.field] = value;
    });

    const kbId = String(data.kbId ?? '');
    const current = kbId ? existing.get(kbId) : undefined;
    const base = {
      row: rowNo,
      kbId,
      title: String(data.title ?? current?.title ?? ''),
      ...(data.region || current
        ? { region: String(data.region ?? current?.region) }
        : {}),
      ...(data.knowledgeType || current
        ? {
            knowledgeType: String(data.knowledgeType ?? current?.knowledgeType),
          }
        : {}),
    };
    const fail = (message: string): StoredRow => ({
      ...base,
      status: 'error',
      error: message,
      changes: [],
    });

    if (!kbId) return fail('KB ID is required.');
    if (seen.has(kbId))
      return fail('This KB ID appears more than once in the file.');
    seen.add(kbId);
    if (error) return fail(error);

    if (!current) {
      for (const f of REQUIRED_FOR_NEW)
        if (!data[f] || (Array.isArray(data[f]) && !data[f].length)) {
          const label = Object.values(COLUMNS).find(
            (c) => c.field === f,
          )!.label;
          return fail(
            `${label.charAt(0).toUpperCase()}${label.slice(1)} is required.`,
          );
        }
      return { ...base, status: 'new', changes: [], data };
    }

    const changes: ImportChange[] = [];
    for (const [key, value] of Object.entries(data) as [
      Field,
      string | string[],
    ][]) {
      if (key === 'kbId') continue;
      const before = current[key as keyof KbArticle];
      if (!same(before, value)) {
        const label = Object.values(COLUMNS).find(
          (c) => c.field === key,
        )!.label;
        changes.push({ field: label, from: show(before), to: show(value) });
      }
    }
    return changes.length
      ? { ...base, status: 'update', changes, data }
      : { ...base, status: 'unchanged', changes: [] };
  }

  /** I2 — writes new and changed articles. Each preview can be applied once. */
  async apply(
    id: string,
    asDrafts: boolean,
    adminId: string,
  ): Promise<ImportResult> {
    const imp = await this.prisma.kbImport.findUnique({ where: { id } });
    if (!imp) throw AppException.notFound('Import not found.');
    if (imp.appliedAt)
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'This import has already been applied.',
      );
    if (Date.now() - imp.createdAt.getTime() > PREVIEW_TTL_MS)
      throw AppException.conflict(
        ErrorCode.CONFLICT,
        'This import preview has expired. Upload the file again.',
      );

    const rows = imp.rows as unknown as StoredRow[];
    const now = new Date();
    return this.prisma.$transaction(
      async (tx) => {
        const { count } = await tx.kbImport.updateMany({
          where: { id, appliedAt: null },
          data: { appliedAt: now, asDrafts },
        });
        if (count !== 1)
          throw AppException.conflict(
            ErrorCode.CONFLICT,
            'This import has already been applied.',
          );

        const added: string[] = [];
        let updated = 0;
        for (const r of rows) {
          if (!r.data || (r.status !== 'new' && r.status !== 'update'))
            continue;
          const d = r.data;
          const current = await tx.kbArticle.findUnique({
            where: { kbId: r.kbId },
          });
          if (current) {
            await tx.kbArticle.update({
              where: { kbId: r.kbId },
              data: {
                ...(d as Prisma.KbArticleUpdateInput),
                updatedById: adminId,
              },
            });
            updated++;
          } else if (r.status === 'new') {
            const title = String(d.title);
            const summary = String(d.summary);
            const slug = await this.content.uniqueId(
              title,
              async (x) => !!(await tx.kbArticle.count({ where: { slug: x } })),
            );
            await tx.kbArticle.create({
              data: {
                kbId: r.kbId,
                slug,
                title,
                cardTitle: String(d.cardTitle ?? title),
                category: String(d.category),
                subcategory: String(d.subcategory ?? ''),
                region: String(d.region),
                knowledgeType: String(d.knowledgeType),
                examRelevance: String(d.examRelevance),
                summary,
                description: String(d.description ?? summary),
                readTime: String(d.readTime ?? ''),
                image: String(d.image ?? ''),
                imageAlt: String(d.imageAlt ?? ''),
                keywords: (d.keywords as string[]) ?? [],
                keyTerms: (d.keyTerms as string[]) ?? [],
                learningObjective: d.learningObjective as string[],
                coreConcept: String(d.coreConcept ?? summary),
                details: {},
                references: [],
                status: asDrafts ? 'draft' : 'published',
                updatedById: adminId,
              },
            });
            added.push(title);
          }
        }
        const skipped = rows.length - added.length - updated;
        await tx.kbImport.update({
          where: { id },
          data: { added: added.length, updated, skipped },
        });
        return { added, updated, skipped, appliedAt: now.toISOString() };
      },
      { timeout: 60_000 },
    );
  }

  /** I3 — the most recent applied import, or null. */
  async latest(): Promise<LastImport | null> {
    const imp = await this.prisma.kbImport.findFirst({
      where: { appliedAt: { not: null } },
      orderBy: { appliedAt: 'desc' },
    });
    return imp
      ? {
          at: imp.appliedAt!.toISOString(),
          file: imp.fileName,
          added: imp.added,
          updated: imp.updated,
          skipped: imp.skipped,
        }
      : null;
  }
}
