import type { ErrorRequestHandler } from 'express';
import type { ErrorCode, ErrorResponse } from '@loopline/shared';
import { AppError, type ErrorDetails } from '../errors.ts';

export const STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  PROJECT_ENDED: 409,
  STALE_STATE: 409,
  USER_CHANGED: 409,
  NOT_A_MEMBER: 403,
  ALREADY_MEMBER: 409,
  ALREADY_GRANTED: 409,
  LAST_CEO: 409,
  INVITATION_PENDING: 409,
  INVITATION_EMAIL_MISMATCH: 403,
  INVITATION_EXPIRED: 409,
  INVITATION_CANCELLED: 409,
  INVITATION_ALREADY_ANSWERED: 409,
  INVALID_CREDENTIALS: 401,
  CODE_INVALID: 400,
  CODE_EXPIRED: 400,
  RESEND_TOO_SOON: 429,
  TOO_MANY_ATTEMPTS: 429,
  // The mail server is the problem, not the request: trying again later can work.
  EMAIL_FAILED: 503,
  INTERNAL: 500,
};

// express.json() fails with an error that has a `type` such as 'entity.parse.failed' (broken JSON,
// 400) or 'entity.too.large' (413), and a 4xx `status`. Both are the client's fault.
function bodyParserStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { type, status } = err as { type?: unknown; status?: unknown };
  if (typeof type !== 'string' || typeof status !== 'number') return undefined;
  return status >= 400 && status < 500 ? status : undefined;
}

// pino-http types the id loosely (string, number or object); ours is always a UUID string.
export function requestIdOf(req: Parameters<ErrorRequestHandler>[1]): string {
  return typeof req.id === 'string' ? req.id : '';
}

export function sendError(
  res: Parameters<ErrorRequestHandler>[2],
  status: number,
  code: ErrorCode,
  requestId: string,
  details: ErrorDetails = {},
): void {
  const body: ErrorResponse = { error: { code, requestId, ...details } };
  res.status(status).json(body);
}

// Express knows this is an error handler because it takes four arguments.
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
  // Too late to send our JSON: let Express close the connection.
  if (res.headersSent) {
    next(err);
    return;
  }

  const requestId = requestIdOf(req);

  if (err instanceof AppError) {
    // For ip-limit.ts, which counts some errors only after the answer.
    res.locals.errorCode = err.code;
    sendError(res, STATUS_BY_CODE[err.code], err.code, requestId, err.details);
    return;
  }

  const clientStatus = bodyParserStatus(err);
  if (clientStatus !== undefined) {
    // Not logged as an error on purpose: a JSON parse message can quote part of the body.
    sendError(res, clientStatus, 'VALIDATION', requestId);
    return;
  }

  // Anything else is a bug. The details go to the log (pino-http logs res.err with the
  // request's line); the client only gets the code and the id to quote.
  res.err = err instanceof Error ? err : new Error(String(err));
  sendError(res, 500, 'INTERNAL', requestId);
};
