import {
  ArgumentsHost,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { AppException } from './app.exception';
import { ErrorCode } from './error-codes';

function run(exception: unknown) {
  const res = {
    headersSent: false,
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({ method: 'GET', path: '/x' }),
    }),
  } as unknown as ArgumentsHost;
  const filter = new AllExceptionsFilter();
  jest
    .spyOn(
      (filter as unknown as { logger: { error: () => void } }).logger,
      'error',
    )
    .mockImplementation(() => undefined);
  filter.catch(exception, host);
  return {
    status: res.status.mock.calls[0][0],
    body: res.json.mock.calls[0][0],
  };
}

describe('AllExceptionsFilter', () => {
  it('serialises AppException with fields', () => {
    const r = run(
      AppException.badRequest('Name is required.', {
        name: 'Name is required.',
      }),
    );
    expect(r).toEqual({
      status: 400,
      body: {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Name is required.',
          fields: { name: 'Name is required.' },
        },
      },
    });
  });

  it('keeps business codes and statuses', () => {
    const r = run(
      AppException.blocked(ErrorCode.NO_EXAMINER_ATTEMPTS, 'No attempts.'),
    );
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('NO_EXAMINER_ATTEMPTS');
  });

  it('maps rate limiting to 429 RATE_LIMITED', () => {
    expect(run(new ThrottlerException())).toMatchObject({
      status: 429,
      body: { error: { code: 'RATE_LIMITED' } },
    });
  });

  it('maps unknown routes to 404 NOT_FOUND without echoing the path', () => {
    expect(run(new NotFoundException('Cannot GET /api/secret'))).toEqual({
      status: 404,
      body: {
        error: {
          code: 'NOT_FOUND',
          message: 'The requested resource was not found.',
        },
      },
    });
  });

  it('hides JSON parser internals', () => {
    const r = run(
      new BadRequestException('Unexpected token } in JSON at position 1'),
    );
    expect(r.body.error.message).toMatch(/must be valid JSON/);
  });

  it('maps Prisma unique violations to 409 CONFLICT', () => {
    const err = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on users_email_key',
      {
        code: 'P2002',
        clientVersion: 'test',
      },
    );
    const r = run(err);
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.body)).not.toContain('users_email_key');
  });

  it('never leaks internal error details (500)', () => {
    const r = run(
      new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2'),
    );
    expect(r.status).toBe(500);
    expect(r.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(r.body)).not.toMatch(/ECONNREFUSED|hunter2/);
  });

  it('maps body-parser 413 errors', () => {
    expect(
      run(Object.assign(new Error('too large'), { status: 413 })).status,
    ).toBe(413);
  });
});
