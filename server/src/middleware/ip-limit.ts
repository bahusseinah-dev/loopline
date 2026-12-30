import type { ErrorCode } from '@loopline/shared';
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../errors.ts';

export type IpLimit = { max: number; windowMs: number };

/**
 * Counts the requests of each IP address in memory, so a restart begins at zero. The window opens
 * with the first request. With `onlyErrors`, a request counts only if it ended with one of these.
 * Throws TOO_MANY_ATTEMPTS.
 */
export function createIpLimit(
  { max, windowMs }: IpLimit,
  { onlyErrors }: { onlyErrors?: readonly ErrorCode[] } = {},
): RequestHandler {
  const failed = (code: unknown) => onlyErrors?.some((one) => one === code) ?? false;

  return rateLimit({
    limit: max,
    windowMs,
    // These headers would say which limit it is and how much of it is left.
    legacyHeaders: false,
    standardHeaders: false,
    // Each request counts when it arrives and is taken back when it ends well. Many guesses sent
    // at the same moment therefore cannot pass the limit together.
    skipSuccessfulRequests: onlyErrors !== undefined,
    requestWasSuccessful: (_req, res) => !failed(res.locals.errorCode),
    handler: (req, _res, next) => {
      const { resetTime } = (req as unknown as { rateLimit: { resetTime: Date } }).rateLimit;
      const waitMs = resetTime.getTime() - Date.now();
      const retryAfterSeconds = Math.max(1, Math.ceil(waitMs / 1_000));
      next(new AppError('TOO_MANY_ATTEMPTS', { retryAfterSeconds }));
    },
  });
}
