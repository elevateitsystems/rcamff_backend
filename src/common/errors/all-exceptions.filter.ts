import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { AppException, FieldErrors } from './app.exception';
import { ErrorCode, codeForStatus } from './error-codes';

interface ErrorBody {
  error: { code: ErrorCode; message: string; fields?: FieldErrors };
}

const GENERIC_500 = 'Something went wrong on our side. Please try again.';

/**
 * Single place that turns any thrown value into the API error contract:
 *   { "error": { "code": "STRING_CODE", "message": "Human readable", "fields": { ... } } }
 * Internal details (stack traces, SQL, library messages) never reach the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    const { status, body } = this.toResponse(exception);

    if (status >= 500) {
      const err =
        exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error(
        `${req.method} ${req.path} → ${status} [${req.requestId ?? '-'}] ${err.message}`,
        err.stack,
      );
    }

    if (res.headersSent) return;
    res.status(status).json(body);
  }

  private toResponse(exception: unknown): { status: number; body: ErrorBody } {
    const make = (
      status: number,
      code: ErrorCode,
      message: string,
      fields?: FieldErrors,
    ) => ({
      status,
      body: { error: fields ? { code, message, fields } : { code, message } },
    });

    if (exception instanceof AppException) {
      return make(
        exception.getStatus(),
        exception.code,
        exception.message,
        exception.fields,
      );
    }

    if (exception instanceof ThrottlerException) {
      return make(
        429,
        ErrorCode.RATE_LIMITED,
        'Too many requests. Please wait a moment and try again.',
      );
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status >= 500)
        return make(status, ErrorCode.INTERNAL_ERROR, GENERIC_500);
      if (status === HttpStatus.NOT_FOUND)
        return make(404, ErrorCode.NOT_FOUND, 'Not found.');
      const response = exception.getResponse();
      const raw =
        typeof response === 'string'
          ? response
          : (response as { message?: unknown }).message;
      const message = Array.isArray(raw)
        ? raw.join('. ')
        : typeof raw === 'string'
          ? raw
          : exception.message;
      // Body-parser JSON errors: don't echo parser internals back to the client.
      if (status === 400 && /JSON/.test(message)) {
        return make(
          400,
          ErrorCode.VALIDATION_ERROR,
          'The request body is not valid JSON.',
        );
      }
      return make(status, codeForStatus(status), message);
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002')
        return make(409, ErrorCode.CONFLICT, 'This record already exists.');
      if (exception.code === 'P2025')
        return make(404, ErrorCode.NOT_FOUND, 'Not found.');
    }

    // body-parser and similar middleware errors carry an HTTP status
    const status = Number(
      (exception as { status?: number; statusCode?: number })?.status ??
        (exception as { statusCode?: number })?.statusCode,
    );
    if (status === 413)
      return make(
        413,
        ErrorCode.PAYLOAD_TOO_LARGE,
        'The request is too large.',
      );
    if (status >= 400 && status < 500)
      return make(
        status,
        codeForStatus(status),
        'The request could not be processed.',
      );

    return make(500, ErrorCode.INTERNAL_ERROR, GENERIC_500);
  }
}
