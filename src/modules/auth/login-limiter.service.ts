import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import Redis from 'ioredis';
import { REDIS } from '../../common/redis/redis.module';

const WINDOW_S = 15 * 60;
/** Failed logins allowed for one email from one IP per window. */
const MAX_PER_EMAIL_IP = 10;
/** Failed logins allowed for one email from all IPs per window (distributed guessing). */
const MAX_PER_EMAIL = 50;

/**
 * Brute-force protection for login, in addition to the per-IP route throttle.
 * Counters are keyed by a hash of the email so no addresses are stored in Redis.
 * The per-email+IP limit means an attacker cannot lock a real user out from their own network.
 */
@Injectable()
export class LoginLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private keys(email: string, ip: string) {
    const id = createHash('sha256').update(email).digest('hex').slice(0, 32);
    return { pair: `wxr:login:fail:${id}:${ip}`, all: `wxr:login:fail:${id}` };
  }

  async isBlocked(email: string, ip: string): Promise<boolean> {
    const { pair, all } = this.keys(email, ip);
    const [p, a] = await this.redis.mget(pair, all);
    return Number(p) >= MAX_PER_EMAIL_IP || Number(a) >= MAX_PER_EMAIL;
  }

  async recordFailure(email: string, ip: string): Promise<void> {
    const { pair, all } = this.keys(email, ip);
    // SET NX starts the window on the first failure; INCR keeps the existing TTL.
    await this.redis
      .multi()
      .set(pair, 0, 'EX', WINDOW_S, 'NX')
      .incr(pair)
      .set(all, 0, 'EX', WINDOW_S, 'NX')
      .incr(all)
      .exec();
  }

  async reset(email: string, ip: string): Promise<void> {
    await this.redis.del(this.keys(email, ip).pair);
  }
}
