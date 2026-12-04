import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { AttemptsService, EXAM_EXPIRY_QUEUE } from './attempts.service';

const SWEEP = 'sweep';

/**
 * Auto-submits Examiner attempts whose time ran out (owner decision: yes, 10 s grace).
 * Each attempt gets a delayed job at its deadline; a sweep every 2 minutes catches anything missed
 * (e.g. Redis restarted). Lazy checks on read/save cover the gap in between.
 */
@Processor(EXAM_EXPIRY_QUEUE)
export class AttemptExpiryProcessor extends WorkerHost {
  private readonly logger = new Logger('ExamExpiry');

  constructor(private readonly attempts: AttemptsService) {
    super();
  }

  async process(job: Job<{ attemptId?: string }>) {
    if (job.name === SWEEP) {
      const n = await this.attempts.finalizeAllExpired();
      if (n) this.logger.log(`Auto-submitted ${n} expired attempt(s)`);
      return n;
    }
    if (job.data.attemptId) return this.attempts.finalize(job.data.attemptId);
    return false;
  }
}

@Injectable()
export class AttemptExpiryScheduler implements OnApplicationBootstrap {
  constructor(@InjectQueue(EXAM_EXPIRY_QUEUE) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    await this.queue.upsertJobScheduler(
      SWEEP,
      { every: 120_000 },
      { name: SWEEP, opts: { removeOnComplete: true, removeOnFail: 50 } },
    );
  }
}
