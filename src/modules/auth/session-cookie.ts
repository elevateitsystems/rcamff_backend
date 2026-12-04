import type { CookieOptions, Response } from 'express';

/**
 * `__Host-` prefix (when Secure): the browser refuses the cookie unless it is Secure,
 * Path=/ and has no Domain — it can never be set or overwritten by a sibling subdomain.
 */
export const sessionCookieName = (secure: boolean) =>
  secure ? '__Host-wxr_sid' : 'wxr_sid';

function baseOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'strict', path: '/' };
}

export function setSessionCookie(
  res: Response,
  secure: boolean,
  token: string,
  expiresAt: Date,
) {
  res.cookie(sessionCookieName(secure), token, {
    ...baseOptions(secure),
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response, secure: boolean) {
  res.clearCookie(sessionCookieName(secure), baseOptions(secure));
}
