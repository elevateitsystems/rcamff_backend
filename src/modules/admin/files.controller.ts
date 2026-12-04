import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { existsSync } from 'fs';
import { join } from 'path';
import { AppException } from '../../common/errors/app.exception';
import { Public } from '../auth/decorators/auth.decorators';
import {
  FILE_TYPES,
  type FileExt,
  STORED_NAME,
  UPLOAD_PURPOSES,
  UploadsService,
} from './uploads.service';

/**
 * Serves uploaded files (case images, KB images, toolkit thumbnails and PDFs).
 * Names are random and immutable, so responses are cached for a year.
 * In production nginx may serve UPLOAD_DIR directly at the same path instead.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('files')
export class FilesController {
  constructor(private readonly uploads: UploadsService) {}

  @Get(':purpose/:name')
  get(
    @Param('purpose') purpose: string,
    @Param('name') name: string,
    @Res() res: Response,
  ) {
    if (
      !(UPLOAD_PURPOSES as readonly string[]).includes(purpose) ||
      !STORED_NAME.test(name)
    )
      throw AppException.notFound('File not found.');
    const path = join(this.uploads.root, purpose, name);
    if (!existsSync(path)) throw AppException.notFound('File not found.');
    const ext = name.split('.').pop() as FileExt;
    res.setHeader('Content-Type', FILE_TYPES[ext]);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    // Public content embedded by the frontend, which may be on another origin.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (ext === 'pdf')
      res.setHeader('Content-Disposition', `inline; filename="${name}"`);
    res.sendFile(path);
  }
}
