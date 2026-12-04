import type { AuthContext } from '../modules/auth/auth.types';

declare global {
  namespace Express {
    interface Request {
      /** Set by requestContext middleware. */
      requestId?: string;
      /** Set by SessionAuthGuard on authenticated requests. */
      auth?: AuthContext;
    }
  }
}

export {};
