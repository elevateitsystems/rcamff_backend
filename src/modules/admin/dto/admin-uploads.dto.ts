import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { UPLOAD_PURPOSES, type UploadPurpose } from '../uploads.service';

/** Validated multipart fields (the file itself is read by the interceptor). */
export class UploadFields {
  @ApiProperty({ enum: UPLOAD_PURPOSES })
  @IsIn(UPLOAD_PURPOSES, { message: 'Choose what the file is for.' })
  purpose!: UploadPurpose;
}

/** Swagger schema of the multipart body. */
export class UploadBody extends UploadFields {
  @ApiProperty({
    type: 'string',
    format: 'binary',
    description:
      'JPG/PNG/WebP image (max 20 MB, ≤ 12,000 px), a PDF for `toolkit-pdf` (max 20 MB) or an MP4/WebM for `video` (max 200 MB).',
  })
  file!: unknown;
}

export class UploadResponse {
  /** Public MinIO URL to store in the content item. @example http://localhost:9000/public/case-view/2026/12/3f2a….webp */
  url!: string;
  /** Images only. @example 1400 */
  width?: number;
  /** Images only. @example 1050 */
  height?: number;
  bytes!: number;
  /** @example image/webp */
  type!: string;
}

/** Swagger schema of the I1 multipart body. */
export class ImportBody {
  @ApiProperty({
    type: 'string',
    format: 'binary',
    description:
      'CSV (UTF-8), max 2 MB / 2000 rows. Columns: KB ID (required), Title, Card Title, Category, Subcategory, Region, Knowledge Type, Exam Relevance, Read Time, Summary, Description, Learning Objective, Core Concept, Keywords, Key Terms, Image, Image Alt. Lists: one item per line or separated by ";".',
  })
  file!: unknown;
}
