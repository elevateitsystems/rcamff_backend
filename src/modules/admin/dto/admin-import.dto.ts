import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export const IMPORT_ROW_STATUSES = [
  'new',
  'update',
  'unchanged',
  'error',
] as const;
export type ImportRowStatus = (typeof IMPORT_ROW_STATUSES)[number];

export class ImportChange {
  /** @example Read time */
  field!: string;
  /** @example 9 min read */
  from!: string;
  /** @example 10 min read */
  to!: string;
}

export class ImportRow {
  /** Spreadsheet row number (the header is row 1). @example 2 */
  row!: number;
  /** @example KB-AGE-012 */
  kbId!: string;
  /** @example Age-Related Alignment Changes */
  title!: string;
  region?: string;
  knowledgeType?: string;
  @ApiProperty({ enum: IMPORT_ROW_STATUSES })
  status!: ImportRowStatus;
  /** Present when status is `error`. @example Learning Objective is required. */
  error?: string;
  @ApiProperty({ type: [ImportChange] })
  changes!: ImportChange[];
}

export class ImportCounts {
  rows!: number;
  new!: number;
  update!: number;
  unchanged!: number;
  error!: number;
}

/** I1 — analysed preview. Nothing is saved to the Knowledge Base until I2. */
export class ImportPreview {
  /** @example cmx8p6lf50001t6yooni9zuey */
  id!: string;
  /** @example WXR_Knowledge_Base_Master.csv */
  fileName!: string;
  /** Recognised column headings, in file order. */
  columns!: string[];
  counts!: ImportCounts;
  @ApiProperty({ type: [ImportRow] })
  rows!: ImportRow[];
}

export class ApplyImportDto {
  /** Create new articles as drafts (updated articles keep their status). */
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  asDrafts?: boolean;
}

/** I2. */
export class ImportResult {
  /** Titles of the new articles. */
  added!: string[];
  updated!: number;
  /** Unchanged and invalid rows. */
  skipped!: number;
  appliedAt!: string;
}

/** I3 — "Last spreadsheet import" note. */
export class LastImport {
  at!: string;
  file!: string;
  added!: number;
  updated!: number;
  skipped!: number;
}
