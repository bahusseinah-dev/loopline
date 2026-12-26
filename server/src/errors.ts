import type { ErrorCode, FieldError } from '@loopline/shared';

// Services throw this. It carries a code, never display text and never an HTTP status:
// services know nothing about HTTP, and the error handler maps the code to a status.
export class AppError extends Error {
  override name = 'AppError';
  readonly code: ErrorCode;
  readonly fields: FieldError[] | undefined;

  constructor(code: ErrorCode, fields?: FieldError[]) {
    super(code);
    this.code = code;
    this.fields = fields;
  }
}
