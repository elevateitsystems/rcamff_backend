import { ConfigService } from '@nestjs/config';
import type { Env } from './env';

/** Typed config access: `config.get('isProd', { infer: true })`. */
export type AppConfig = ConfigService<Env, true>;
