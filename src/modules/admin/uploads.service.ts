import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { imageSize } from 'image-size';
import { join, resolve } from 'path';
import { AppException } from '../../common/errors/app.exception';
import type { AppConfig } from '../../config/app-config';

export const UPLOAD_PURPOSES = [
  'case-view',
  'article-image',
  'toolkit-thumbnail',
  'toolkit-pdf',
] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
/** Images larger than this in either dimension are rejected (decompression-bomb guard). */
const MAX_IMAGE_PX = 12_000;

export const FILE_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
} as const;
export type FileExt = keyof typeof FILE_TYPES;

/** Stored file names: random hex + known extension (nothing from the client is reused). */
export const STORED_NAME = /^[a-f0-9]{32}\.(jpg|png|webp|pdf)$/;

/** Detects the real type from the first bytes; the client's MIME type is not trusted. */
export function sniff(buf: Buffer): FileExt | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return 'jpg';
  if (
    buf.length >= 8 &&
    buf
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'png';
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'webp';
  if (buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') return 'pdf';
  return null;
}

export interface IncomingFile {
  buffer: Buffer;
  size: number;
  originalname: string;
}

/** Local-disk storage under UPLOAD_DIR, served by FilesController at /api/files. */
@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);
  readonly root: string;
  private readonly publicBase: string;

  constructor(@Inject(ConfigService) config: AppConfig) {
    this.root = resolve(config.get('UPLOAD_DIR', { infer: true }));
    this.publicBase = `${new URL(config.get('APP_URL', { infer: true })).origin}/api/files`;
  }

  async store(
    purpose: UploadPurpose,
    file: IncomingFile | undefined,
  ): Promise<{
    url: string;
    width?: number;
    height?: number;
    bytes: number;
    type: string;
  }> {
    if (!file?.buffer?.length)
      throw AppException.badRequest('Choose a file to upload.', {
        file: 'Choose a file to upload.',
      });
    const ext = sniff(file.buffer);
    const wantPdf = purpose === 'toolkit-pdf';
    if (!ext || (wantPdf ? ext !== 'pdf' : ext === 'pdf')) {
      const msg = wantPdf
        ? 'Upload a PDF file.'
        : 'Upload a JPG, PNG or WebP image.';
      throw AppException.badRequest(msg, { file: msg });
    }

    let width: number | undefined;
    let height: number | undefined;
    if (ext !== 'pdf') {
      try {
        ({ width, height } = imageSize(file.buffer));
      } catch {
        throw AppException.badRequest('This image could not be read.', {
          file: 'This image could not be read.',
        });
      }
      if (!width || !height || width > MAX_IMAGE_PX || height > MAX_IMAGE_PX)
        throw AppException.badRequest(
          `Images must be at most ${MAX_IMAGE_PX} px on each side.`,
          { file: `Images must be at most ${MAX_IMAGE_PX} px on each side.` },
        );
    }

    const name = `${randomBytes(16).toString('hex')}.${ext}`;
    const dir = join(this.root, purpose);
    await mkdir(dir, { recursive: true, mode: 0o750 });
    await writeFile(join(dir, name), file.buffer, { mode: 0o640, flag: 'wx' });
    this.logger.log(`Stored ${purpose}/${name} (${file.size} bytes)`);
    return {
      url: `${this.publicBase}/${purpose}/${name}`,
      ...(width ? { width, height } : {}),
      bytes: file.size,
      type: FILE_TYPES[ext],
    };
  }
}
