import { errorResponseSchema, type ErrorCode, type FieldError } from '@loopline/shared';
import type { z } from 'zod';

/** A request that failed. It carries a code, and the screen turns it into text (G12). */
export class ApiError extends Error {
  override name = 'ApiError';
  readonly code: ErrorCode;
  readonly fields: FieldError[];
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: ErrorCode,
    details: { fields?: FieldError[] | undefined; retryAfterSeconds?: number | undefined } = {},
  ) {
    super(code);
    this.code = code;
    this.fields = details.fields ?? [];
    this.retryAfterSeconds = details.retryAfterSeconds;
  }
}

/**
 * Sends a request and returns the answer, checked with `schema`. Throws an ApiError. No
 * connection, or an answer that is not ours, is INTERNAL: the user can only try again.
 */
export async function apiRequest<T>(
  schema: z.ZodType<T>,
  path: `/api/${string}`,
  options: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const { method = 'GET', body, signal } = options;

  let ok: boolean;
  let json: unknown;
  try {
    const response = await fetch(path, {
      method,
      ...(signal && { signal }),
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    ok = response.ok;
    json = await response.json();
  } catch (error) {
    // Stopped on purpose, for example because the page was closed.
    if (signal?.aborted) throw error;
    throw new ApiError('INTERNAL');
  }

  if (ok) {
    const answer = schema.safeParse(json);
    if (answer.success) return answer.data;
  }
  const failure = errorResponseSchema.safeParse(json);
  if (failure.success) throw new ApiError(failure.data.error.code, failure.data.error);
  throw new ApiError('INTERNAL');
}
