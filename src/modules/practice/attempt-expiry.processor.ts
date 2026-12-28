import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue } from 'bullmq';
import type { AppConfig } from '../../config/app-config';
import { MailService } from '../../mail/mail.service';
import { emailLayout, escapeHtml } from '../../mail/templates/layout';
import {
  AttemptsService,
  EXAM_EXPIRY_QUEUE,
  MARKING_RETRY_MS,
} from './attempts.service';

const SWEEP = 'sweep';

/**
 * Submits and marks Examiner attempts whose time ran out (owner decision: yes, 10 s grace).
 * Each attempt gets a delayed job at its deadline; a sweep every 2 minutes queues anything missed
 * (e.g. Redis restarted). If the AI is unavailable the job retries after 1, 5, 15 and 60 minutes, then
 * an admin is alerted.
 */
@Processor(EXAM_EXPIRY_QUEUE, {
  concurrency: 5, // marking mostly waits for the AI
  settings: {
    backoffStrategy: (attemptsMade: number) =>
      MARKING_RETRY_MS[attemptsMade - 1] ?? MARKING_RETRY_MS.at(-1)!,
  },
})
export class AttemptExpiryProcessor extends WorkerHost {
  private readonly logger = new Logger('ExamExpiry');

  constructor(
    private readonly attempts: AttemptsService,
    private readonly mail: MailService,
    @Inject(ConfigService) private readonly config: AppConfig,
  ) {
    super();
  }

  async process(job: Job<{ attemptId?: string }>) {
    if (job.name === SWEEP) {
      await this.attempts.forgetOldFailures();
      return this.attempts.queueExpired();
    }
    if (!job.data.attemptId) return false;
    const outcome = await this.attempts.markAttempt(job.data.attemptId);
    // Throwing schedules the next try. "busy": check later that the other marking succeeded.
    if (outcome === 'failed' || outcome === 'busy')
      throw new Error(`Attempt ${job.data.attemptId}: marking ${outcome}`);
    return outcome;
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ attemptId?: string }> | undefined) {
    if (!job?.data.attemptId || job.attemptsMade < (job.opts.attempts ?? 1))
      return;
    const message = `Examiner attempt ${job.data.attemptId} could not be marked after ${job.attemptsMade} tries. The student's answer is saved. Check the AI provider (table ai_runs has the errors). Marking is tried again tomorrow, or as soon as the student submits again.`;
    this.logger.error(message);
    const to = this.config.get('SUPPORT_EMAIL', { infer: true });
    if (!to) return;
    try {
      await this.mail.send({
        to,
        subject: '[Alert] An Examiner report could not be marked',
        html: emailLayout(
          this.config.get('APP_NAME', { infer: true }),
          `<p>${escapeHtml(message)}</p>`,
        ),
        text: message,
      });
    } catch (e) {
      this.logger.warn(`alert email not queued: ${(e as Error).message}`);
    }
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
