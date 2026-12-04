import { Injectable, OnModuleInit } from '@nestjs/common';
import { argon2id, hash, verify } from 'argon2';

export const PASSWORD_MIN = 8;
/** Upper bound stops multi-megabyte "passwords" being fed to the hasher. */
export const PASSWORD_MAX = 128;

// OWASP-recommended argon2id parameters (19 MiB, 2 passes) — ~20 ms per hash.
const OPTIONS = {
  type: argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

@Injectable()
export class PasswordService implements OnModuleInit {
  /** Verified against when the account doesn't exist, so response time doesn't reveal it. */
  private dummyHash = '';

  async onModuleInit() {
    this.dummyHash = await hash('dummy-password-for-timing', OPTIONS);
  }

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  /** Constant-ish time: always runs one argon2 verification, even with no stored hash. */
  async verify(storedHash: string | null | undefined, password: string) {
    try {
      const ok = await verify(storedHash || this.dummyHash, password);
      return Boolean(storedHash) && ok;
    } catch {
      return false; // malformed stored hash
    }
  }
}
