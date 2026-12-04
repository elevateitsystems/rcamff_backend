import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('HTTP');
const QUIET_PATHS = new Set(['/api/health']);

/**
 * Assigns a request id (echoed as X-Request-Id) and logs one line per request:
 * method, path (no query string, so tokens never reach the logs), status, duration.
 */
export function requestContext(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const incoming = req.header('x-request-id');
  req.requestId =
    incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.requestId);

  const start = process.hrtime.bigint();
  res.on('finish', () => {
    if (QUIET_PATHS.has(req.path) && res.statusCode < 400) return;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const line = `${req.method} ${req.path} ${res.statusCode} ${ms.toFixed(1)}ms [${req.requestId}]`;
    if (res.statusCode >= 500) logger.error(line);
    else if (res.statusCode >= 400) logger.warn(line);
    else logger.log(line);
  });
  next();
}
