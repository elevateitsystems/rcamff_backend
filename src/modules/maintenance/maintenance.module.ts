import { BullModule, InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  Inject,
  Injectable,
  Logger,
  Module,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import type { AppConfig } from '../../config/app-config';
import { PrismaService } from '../../prisma/prisma.service';
import { SessionService } from '../auth/session.service';

const QUEUE = 'maintenance';
const CLEANUP = 'daily-cleanup';
const DAY_MS = 86_400_000;

/**
 * Daily housekeeping: deletes dead sessions, spent password-reset tokens, and AI call logs and coach
 * messages older than AI_LOG_RETENTION_DAYS.
 * Uses a BullMQ job scheduler, so it runs once per day across all app instances.
 */
@Processor(QUEUE)
export class MaintenanceProcessor extends WorkerHost {
  private readonly logger = new Logger('Maintenance');

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    @Inject(ConfigService) private readonly config: AppConfig,
  ) {
    super();
  }

  async process() {
    const sessions = await this.sessions.purgeDead();
    const { count: resetTokens } =
      await this.prisma.passwordResetToken.deleteMany({
        where: {
          OR: [
            { expiresAt: { lt: new Date() } },
            { usedAt: { lt: new Date(Date.now() - DAY_MS) } },
          ],
        },
      });
    const days = this.config.get('AI_LOG_RETENTION_DAYS', { infer: true });
    const old = { createdAt: { lt: new Date(Date.now() - days * DAY_MS) } };
    const { count: aiRuns } = await this.prisma.aiRun.deleteMany({
      where: old,
    });
    const { count: coachMessages } = await this.prisma.coachMessage.deleteMany({
      where: old,
    });
    this.logger.log(
      `Cleanup removed ${sessions} sessions, ${resetTokens} reset tokens, ${aiRuns} AI runs and ${coachMessages} coach messages`,
    );
    return { sessions, resetTokens, aiRuns, coachMessages };
  }
}

@Injectable()
export class MaintenanceScheduler implements OnApplicationBootstrap {
  constructor(@InjectQueue(QUEUE) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    // Idempotent: re-registering the same scheduler id just updates it.
    await this.queue.upsertJobScheduler(
      CLEANUP,
      { pattern: '30 3 * * *', tz: 'Australia/Sydney' },
      { name: CLEANUP, opts: { removeOnComplete: 30, removeOnFail: 100 } },
    );
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: QUEUE })],
  providers: [MaintenanceProcessor, MaintenanceScheduler],
})
export class MaintenanceModule {}
