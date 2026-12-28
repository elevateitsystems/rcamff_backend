import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import Redis from 'ioredis';
import type { AppConfig } from './config/app-config';
import { validateEnv } from './config/env';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter';
import { ClientLinksModule } from './common/http/client-origin';
import { REDIS, RedisModule, redisOptions } from './common/redis/redis.module';
import { StorageModule } from './common/storage/storage.module';
import { MailModule } from './mail/mail.module';
import { AuthModule } from './modules/auth/auth.module';
import { RolesGuard } from './modules/auth/guards/roles.guard';
import { SessionAuthGuard } from './modules/auth/guards/session-auth.guard';
import { HealthController } from './modules/health/health.controller';
import { AdminModule } from './modules/admin/admin.module';
import { BillingModule } from './modules/billing/billing.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ContentModule } from './modules/content/content.module';
import { CoachModule } from './modules/coach/coach.module';
import { LearningModule } from './modules/learning/learning.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { PracticeModule } from './modules/practice/practice.module';
import { ReferralsModule } from './modules/referrals/referrals.module';
import { UsersModule } from './modules/users/users.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      expandVariables: true,
      validate: validateEnv,
    }),
    RedisModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: AppConfig) => ({
        connection: redisOptions(config),
        prefix: 'wxr',
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [REDIS],
      useFactory: (redis: Redis) => ({
        // Global default per client IP. Sensitive routes add stricter @Throttle() limits.
        throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
        storage: new ThrottlerStorageRedisService(redis),
      }),
    }),
    PrismaModule,
    ClientLinksModule,
    StorageModule,
    MailModule,
    AuthModule,
    UsersModule,
    MaintenanceModule,
    CatalogModule,
    BillingModule,
    ContentModule,
    LearningModule,
    PracticeModule,
    CoachModule,
    ReferralsModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [
    // Order matters: rate limit → authenticate → authorise.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
