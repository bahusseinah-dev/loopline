import type { ErrorCode, FieldError } from '@loopline/shared';

// Services throw this. It carries a code, never display text and never an HTTP status:
// services know nothing about HTTP, and the error handler maps the code to a status.
export type ErrorDetails = {
  fields?: FieldError[];
  /** For errors that go away by waiting, such as RESEND_TOO_SOON and TOO_MANY_ATTEMPTS. */
  retryAfterSeconds?: number;
};

export class AppError extends Error {
  override name = 'AppError';
  readonly code: ErrorCode;
  readonly details: ErrorDetails;

  constructor(code: ErrorCode, details: ErrorDetails = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}
