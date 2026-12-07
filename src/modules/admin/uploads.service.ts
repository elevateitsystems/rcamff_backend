import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { imageSize } from 'image-size';
import { AppException } from '../../common/errors/app.exception';
import { StorageService } from '../../common/storage/storage.service';

export const UPLOAD_PURPOSES = [
  'case-view',
  'article-image',
  'toolkit-thumbnail',
  'toolkit-pdf',
  'video',
] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

const MB = 1024 * 1024;
export const MAX_IMAGE_BYTES = 20 * MB;
export const MAX_PDF_BYTES = 20 * MB;
export const MAX_VIDEO_BYTES = 200 * MB;
/** Largest file any purpose accepts (multipart limit). */
export const MAX_UPLOAD_BYTES = MAX_VIDEO_BYTES;
/** Images larger than this in either dimension are rejected (decompression-bomb guard). */
const MAX_IMAGE_PX = 12_000;

export const FILE_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
} as const;
export type FileExt = keyof typeof FILE_TYPES;
type Kind = 'image' | 'pdf' | 'video';
const kindOf = (ext: FileExt): Kind =>
  ext === 'pdf' ? 'pdf' : ext === 'mp4' || ext === 'webm' ? 'video' : 'image';

const ACCEPTS: Record<UploadPurpose, { kind: Kind; message: string }> = {
  'case-view': { kind: 'image', message: 'Upload a JPG, PNG or WebP image.' },
  'article-image': {
    kind: 'image',
    message: 'Upload a JPG, PNG or WebP image.',
  },
  'toolkit-thumbnail': {
    kind: 'image',
    message: 'Upload a JPG, PNG or WebP image.',
  },
  'toolkit-pdf': { kind: 'pdf', message: 'Upload a PDF file.' },
  video: { kind: 'video', message: 'Upload an MP4 or WebM video.' },
};
const LIMITS: Record<Kind, number> = {
  image: MAX_IMAGE_BYTES,
  pdf: MAX_PDF_BYTES,
  video: MAX_VIDEO_BYTES,
};

/** Detects the real type from the first bytes; the client's name and MIME type are not trusted. */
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
  // ISO BMFF: "ftyp" box at offset 4 with an MP4-family brand
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    if (/^(isom|iso2|iso5|iso6|mp41|mp42|avc1|dash|M4V |MSNV)$/.test(brand))
      return 'mp4';
  }
  // EBML header + "webm" doctype near the start
  if (
    buf.length >= 4 &&
    buf.readUInt32BE(0) === 0x1a45dfa3 &&
    buf.subarray(0, 64).includes(Buffer.from('webm'))
  )
    return 'webm';
  return null;
}

export interface IncomingFile {
  buffer: Buffer;
  size: number;
  originalname: string;
}

export interface UploadResult {
  url: string;
  width?: number;
  height?: number;
  bytes: number;
  type: string;
}

/** F1 — validates an upload and stores it in MinIO under `<purpose>/<yyyy>/<mm>/<random>.<ext>`. */
@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);

  constructor(private readonly storage: StorageService) {}

  async store(
    purpose: UploadPurpose,
    file: IncomingFile | undefined,
  ): Promise<UploadResult> {
    if (!file?.buffer?.length)
      throw AppException.badRequest('Choose a file to upload.', {
        file: 'Choose a file to upload.',
      });
    const accepts = ACCEPTS[purpose];
    const ext = sniff(file.buffer);
    if (!ext || kindOf(ext) !== accepts.kind)
      throw AppException.badRequest(accepts.message, {
        file: accepts.message,
      });
    const limit = LIMITS[accepts.kind];
    if (file.size > limit) {
      const msg = `This file is too large (max ${limit / MB} MB).`;
      throw AppException.badRequest(msg, { file: msg });
    }

    let width: number | undefined;
    let height: number | undefined;
    if (accepts.kind === 'image') {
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

    const now = new Date();
    const key = `${purpose}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomBytes(16).toString('hex')}.${ext}`;
    const stored = await this.storage.put(key, file.buffer, FILE_TYPES[ext], {
      downloadName:
        accepts.kind === 'pdf'
          ? file.originalname?.replace(/\.[^.]*$/, '').slice(0, 80) + '.pdf'
          : undefined,
    });
    this.logger.log(`Stored ${key} (${file.size} bytes)`);
    return {
      url: stored.url,
      ...(width ? { width, height } : {}),
      bytes: file.size,
      type: FILE_TYPES[ext],
    };
  }
}
