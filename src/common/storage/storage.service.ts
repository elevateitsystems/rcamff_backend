import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetBucketPolicyCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-codes';
import type { AppConfig } from '../../config/app-config';

export interface StoredObject {
  key: string;
  url: string;
}

/**
 * Object storage on MinIO (or any S3-compatible service). Every uploaded file lives here;
 * the API stores only the public URL. Objects get random, immutable keys.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client | null;
  readonly bucket: string | undefined;
  private readonly publicBase: string | undefined;

  constructor(@Inject(ConfigService) config: AppConfig) {
    this.bucket = config.get('AWS_S3_BUCKET', { infer: true });
    const endpoint = config.get('AWS_S3_ENDPOINT', { infer: true });
    const region = config.get('AWS_REGION', { infer: true });
    const pathStyle = config.get('AWS_S3_FORCE_PATH_STYLE', { infer: true });
    const accessKeyId = config.get('AWS_ACCESS_KEY_ID', { infer: true });
    const secretAccessKey = config.get('AWS_SECRET_ACCESS_KEY', {
      infer: true,
    });

    this.client =
      this.bucket && accessKeyId && secretAccessKey
        ? new S3Client({
            region,
            endpoint,
            forcePathStyle: pathStyle,
            credentials: { accessKeyId, secretAccessKey },
          })
        : null;

    const custom = config.get('AWS_S3_PUBLIC_URL', { infer: true });
    this.publicBase = custom
      ? custom.replace(/\/+$/, '')
      : this.bucket
        ? endpoint
          ? pathStyle
            ? `${endpoint.replace(/\/+$/, '')}/${this.bucket}`
            : `${new URL(endpoint).protocol}//${this.bucket}.${new URL(endpoint).host}`
          : `https://${this.bucket}.s3.${region}.amazonaws.com`
        : undefined;
  }

  get configured() {
    return this.client !== null;
  }

  /**
   * Makes sure the bucket exists. A bucket created here gets a public-read policy for objects
   * (uploads are public content: case images, KB images, toolkit PDFs). An existing bucket's
   * policy is never changed — only checked.
   */
  async onModuleInit() {
    if (!this.client || !this.bucket) {
      this.logger.warn('File storage is not configured: uploads are disabled');
      return;
    }
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (e) {
      const status = (e as { $metadata?: { httpStatusCode?: number } })
        .$metadata?.httpStatusCode;
      if (status !== 404) {
        this.logger.warn(
          `Storage bucket "${this.bucket}" is not reachable: ${(e as Error).message}`,
        );
        return;
      }
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      await this.client.send(
        new PutBucketPolicyCommand({
          Bucket: this.bucket,
          Policy: JSON.stringify({
            Version: '2012-10-17',
            Statement: [
              {
                Effect: 'Allow',
                Principal: { AWS: ['*'] },
                Action: ['s3:GetObject'],
                Resource: [`arn:aws:s3:::${this.bucket}/*`],
              },
            ],
          }),
        }),
      );
      this.logger.log(`Created storage bucket "${this.bucket}" (public read)`);
      return;
    }
    try {
      await this.client.send(
        new GetBucketPolicyCommand({ Bucket: this.bucket }),
      );
    } catch {
      this.logger.warn(
        `Storage bucket "${this.bucket}" has no access policy: uploaded files will not be publicly readable until objects are allowed anonymous GET.`,
      );
    }
  }

  private s3(): S3Client {
    if (!this.client)
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.STORAGE_UNAVAILABLE,
        'File uploads are not available right now. Please try again later.',
      );
    return this.client;
  }

  urlFor(key: string): string {
    return `${this.publicBase}/${key}`;
  }

  async put(
    key: string,
    body: Buffer,
    contentType: string,
    opts: { downloadName?: string } = {},
  ): Promise<StoredObject> {
    await this.s3().send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ContentLength: body.length,
        CacheControl: 'public, max-age=31536000, immutable',
        ...(opts.downloadName
          ? {
              ContentDisposition: `inline; filename="${opts.downloadName.replace(/[^\w.-]/g, '_')}"`,
            }
          : {}),
      }),
    );
    return { key, url: this.urlFor(key) };
  }

  async delete(key: string): Promise<void> {
    await this.s3().send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }
}
