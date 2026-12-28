import { randomBytes } from 'crypto';
import type Redis from 'ioredis';

const TTL_MS = 120_000;
const POLL_MS = 250;
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

/**
 * Runs `work` while holding a Redis lock; callers with the same key take turns. The lock expires by
 * itself, so a crashed server cannot block anyone for more than two minutes. It saves duplicate work;
 * database constraints remain the final guard.
 */
export async function withLock<T>(
  redis: Redis,
  name: string,
  work: () => Promise<T>,
): Promise<T> {
  const key = `wxr:lock:${name}`;
  const token = randomBytes(12).toString('hex');
  while ((await redis.set(key, token, 'PX', TTL_MS, 'NX')) !== 'OK')
    await new Promise((r) => setTimeout(r, POLL_MS));
  try {
    return await work();
  } finally {
    await redis.eval(RELEASE, 1, key, token).catch(() => undefined);
  }
}
