import type { NextFunction, Request, Response } from 'express';
import { ErrorCode } from '../errors/error-codes';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function requestOrigin(req: Request): string | null {
  const origin = req.header('origin');
  if (origin && origin !== 'null') return origin;
  const referer = req.header('referer');
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

/**
 * CSRF defence (in addition to SameSite=Strict cookies).
 * A state-changing request that carries a session cookie must come from an allowed origin.
 * Requests without the cookie carry no ambient authority, so they are not affected
 * (e.g. server-to-server webhooks).
 */
export function originCheck(
  allowedOrigins: string[],
  sessionCookieName: string,
) {
  const allowed = new Set(allowedOrigins);
  return (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method) || !req.cookies?.[sessionCookieName])
      return next();
    const origin = requestOrigin(req);
    if (origin && allowed.has(origin)) return next();
    res.status(403).json({
      error: {
        code: ErrorCode.FORBIDDEN,
        message:
          'This request was blocked because it came from an unknown origin.',
      },
    });
  };
}
