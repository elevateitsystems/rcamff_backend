import {
  Global,
  Inject,
  Injectable,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis, { RedisOptions } from 'ioredis';
import type { AppConfig } from '../../config/app-config';

export const REDIS = Symbol('REDIS');

export function redisOptions(config: AppConfig): RedisOptions {
  return {
    host: config.get('REDIS_HOST', { infer: true }),
    port: config.get('REDIS_PORT', { infer: true }),
    username: config.get('REDIS_USERNAME', { infer: true }),
    password: config.get('REDIS_PASSWORD', { infer: true }),
    db: config.get('REDIS_DB', { infer: true }),
    // Required by BullMQ workers; harmless for normal commands.
    maxRetriesPerRequest: null,
  };
}

@Injectable()
class RedisShutdown implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async onApplicationShutdown() {
    await this.redis.quit().catch(() => undefined);
  }
}

/** One shared ioredis connection for rate limiting, caches and locks. */
@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: (config: AppConfig) => new Redis(redisOptions(config)),
    },
    RedisShutdown,
  ],
  exports: [REDIS],
})
export class RedisModule {}
