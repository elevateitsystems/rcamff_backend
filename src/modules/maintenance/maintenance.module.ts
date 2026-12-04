import { BullModule, InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  Injectable,
  Logger,
  Module,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { SessionService } from '../auth/session.service';

const QUEUE = 'maintenance';
const CLEANUP = 'daily-cleanup';
const DAY_MS = 86_400_000;

/**
 * Daily housekeeping: deletes dead sessions and spent password-reset tokens.
 * Uses a BullMQ job scheduler, so it runs once per day across all app instances.
 */
@Processor(QUEUE)
export class MaintenanceProcessor extends WorkerHost {
  private readonly logger = new Logger('Maintenance');

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {
    super();
  }

  async process(): Promise<{ sessions: number; resetTokens: number }> {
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
    this.logger.log(
      `Cleanup removed ${sessions} sessions and ${resetTokens} reset tokens`,
    );
    return { sessions, resetTokens };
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
