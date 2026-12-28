import type { Job } from 'bullmq';
import { AttemptExpiryProcessor } from './attempt-expiry.processor';
import type { AttemptsService } from './attempts.service';

describe('AttemptExpiryProcessor', () => {
  const send = jest.fn();
  const attempts = {
    markAttempt: jest.fn(),
    queueExpired: jest.fn(),
    forgetOldFailures: jest.fn(),
  };
  const processor = new AttemptExpiryProcessor(
    attempts as unknown as AttemptsService,
    { send } as never,
    {
      get: (k: string) =>
        k === 'SUPPORT_EMAIL' ? 'support@example.test' : 'App',
    } as never,
  );
  const job = (attemptsMade = 1, name = 'finalize') =>
    ({
      name,
      attemptsMade,
      opts: { attempts: 5 },
      data: name === 'finalize' ? { attemptId: 'a1' } : {},
    }) as unknown as Job<{ attemptId?: string }>;

  beforeEach(() => jest.clearAllMocks());

  it.each(['failed', 'busy'])('retries when marking is %s', async (outcome) => {
    attempts.markAttempt.mockResolvedValue(outcome);
    await expect(processor.process(job())).rejects.toThrow(outcome);
  });

  it.each(['submitted', 'gone'])('is done when %s', async (outcome) => {
    attempts.markAttempt.mockResolvedValue(outcome);
    await expect(processor.process(job())).resolves.toBe(outcome);
  });

  it('only queues work during the sweep', async () => {
    await processor.process(job(1, 'sweep'));
    expect(attempts.queueExpired).toHaveBeenCalledTimes(1);
    expect(attempts.markAttempt).not.toHaveBeenCalled();
  });

  it('alerts an admin after the last try only', async () => {
    await processor.onFailed(job(4));
    expect(send).not.toHaveBeenCalled();
    await processor.onFailed(job(5));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'support@example.test' }),
    );
  });
});
