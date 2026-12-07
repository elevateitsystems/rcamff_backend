import { HttpException, HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-codes';

export type FieldErrors = Record<string, string>;

/**
 * The only exception type business code should throw.
 * Serialised by AllExceptionsFilter as `{ error: { code, message, fields? } }`.
 */
export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: ErrorCode,
    message: string,
    readonly fields?: FieldErrors,
  ) {
    super(message, status);
  }

  static badRequest(message: string, fields?: FieldErrors) {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      message,
      fields,
    );
  }
  static unauthenticated(message = 'Please log in to continue.') {
    return new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.UNAUTHENTICATED,
      message,
    );
  }
  static forbidden(
    message = 'You do not have permission to perform this action.',
  ) {
    return new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, message);
  }
  static suspended() {
    return new AppException(
      HttpStatus.FORBIDDEN,
      ErrorCode.ACCOUNT_SUSPENDED,
      'Your account is suspended. Please contact support.',
    );
  }
  static notFound(message = 'The requested resource was not found.') {
    return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, message);
  }
  static conflict(code: ErrorCode, message: string) {
    return new AppException(HttpStatus.CONFLICT, code, message);
  }
  static rateLimited(
    message = 'Too many requests. Please wait a moment and try again.',
  ) {
    return new AppException(
      HttpStatus.TOO_MANY_REQUESTS,
      ErrorCode.RATE_LIMITED,
      message,
    );
  }
  /** Business rule blocked the action (422). */
  static blocked(code: ErrorCode, message: string) {
    return new AppException(HttpStatus.UNPROCESSABLE_ENTITY, code, message);
  }
}
