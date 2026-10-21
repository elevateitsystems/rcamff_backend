import { Injectable } from '@nestjs/common';
import { SazedStorage } from './common/lib/Disk/SazedStorage';

@Injectable()
export class AppService {
  getHello(): string {
    return 'Hello world';
  }

  private sanitizeFileName(originalName: string): string {
    const base = (originalName || 'file').split(/[/\\]/).pop() || 'file';
    const dot = base.lastIndexOf('.');
    const rawExt = dot > 0 ? base.slice(dot + 1) : '';
    const rawName = dot > 0 ? base.slice(0, dot) : base;

    const name = rawName
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const ext = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '');
    const safeName = name || 'file';

    return ext ? `${safeName}.${ext}` : safeName;
  }

  async test(image: Express.Multer.File) {
    try {
      const { originalname, mimetype, size, buffer: fileBuffer } = image;

      const fileName = this.sanitizeFileName(originalname);
      const fixedFileUrl = SazedStorage.url(fileName);

      await SazedStorage.put(fileName, fileBuffer);

      return {
        success: true,
        message: 'Image uploaded successfully',
        data: {
          fileName,
          mimeType: mimetype,
          size,
          driver: SazedStorage.getConfig()?.driver ?? 'unknown',
        },
        url: fixedFileUrl,
      };
    } catch (error) {
      const driver = SazedStorage.getConfig()?.driver ?? 'unknown';
      const isNetworkError =
        (error as any)?.code === 'NetworkingError' ||
        String(error).includes('NetworkingError');

      throw new Error(
        isNetworkError
          ? `Storage connection failed: the "${driver}" driver is unreachable. ` +
            `Verify your storage service is running and your environment variables are correct.`
          : `Failed to upload image: ${(error as Error)?.message ?? error}`,
      );
    }
  }
}
