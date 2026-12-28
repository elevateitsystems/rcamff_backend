/**
 * Stable machine-readable error codes (API contract shared with the frontend).
 * Never rename a code once the frontend depends on it.
 */
export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  /** Access token expired: call POST /auth/refresh, then retry. */
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  /** Refresh token unknown, expired, revoked or already used: sign in again. */
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  FORBIDDEN: 'FORBIDDEN',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',

  // Auth
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  INVALID_TOKEN: 'INVALID_TOKEN',

  // Practice
  CASE_LOCKED: 'CASE_LOCKED',
  COACH_LIMIT_REACHED: 'COACH_LIMIT_REACHED',
  NO_EXAMINER_ATTEMPTS: 'NO_EXAMINER_ATTEMPTS',
  EXAM_NOT_AVAILABLE: 'EXAM_NOT_AVAILABLE',
  COACH_NOT_AVAILABLE: 'COACH_NOT_AVAILABLE',
  ATTEMPT_EXPIRED: 'ATTEMPT_EXPIRED',
  ATTEMPT_NOT_ACTIVE: 'ATTEMPT_NOT_ACTIVE',
  ALREADY_SUBMITTED: 'ALREADY_SUBMITTED',
  /** AI marking failed: the student's work is kept, submit again. */
  MARKING_UNAVAILABLE: 'MARKING_UNAVAILABLE',

  // Commerce / referrals
  PAYMENT_REQUIRED: 'PAYMENT_REQUIRED',
  PAYMENTS_UNAVAILABLE: 'PAYMENTS_UNAVAILABLE',
  PLAN_ACTIVE: 'PLAN_ACTIVE',
  NOT_REFUNDABLE: 'NOT_REFUNDABLE',

  // Platform
  STORAGE_UNAVAILABLE: 'STORAGE_UNAVAILABLE',
  DUPLICATE_INVITE: 'DUPLICATE_INVITE',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Default code for a bare HTTP status (used when an error has no explicit code). */
export function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return ErrorCode.VALIDATION_ERROR;
    case 401:
      return ErrorCode.UNAUTHENTICATED;
    case 403:
      return ErrorCode.FORBIDDEN;
    case 404:
      return ErrorCode.NOT_FOUND;
    case 409:
      return ErrorCode.CONFLICT;
    case 413:
      return ErrorCode.PAYLOAD_TOO_LARGE;
    case 429:
      return ErrorCode.RATE_LIMITED;
    default:
      return status >= 500
        ? ErrorCode.INTERNAL_ERROR
        : ErrorCode.VALIDATION_ERROR;
  }
}
