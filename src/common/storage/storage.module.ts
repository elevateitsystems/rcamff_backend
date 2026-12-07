import { Global, Module } from '@nestjs/common';
import { StorageService } from './storage.service';

/** MinIO / S3 object storage, available everywhere. */
@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
