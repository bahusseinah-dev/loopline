import {
  errorResponseSchema,
  USER_ID_HEADER,
  type ErrorCode,
  type FieldError,
} from '@loopline/shared';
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

type RequestOptions = { signal?: AbortSignal } & (
  | { method?: 'GET' }
  | {
      method: 'POST' | 'PUT';
      body?: unknown;
      /**
       * The user that the page was opened for, remembered since then and not read again when
       * sending. If somebody else signed in from another tab meanwhile, the server answers
       * USER_CHANGED and saves nothing (D147). Null only for signing up, in and out. It must
       * always be written, so that no new form can forget it.
       */
      userId: string | null;
    }
);

/**
 * Sends a request and returns the answer, checked with `schema`. Throws an ApiError. No
 * connection, or an answer that is not ours, is INTERNAL: the user can only try again.
 */
export async function apiRequest<T>(
  schema: z.ZodType<T>,
  path: `/api/${string}`,
  options: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', signal } = options;
  const { body, userId = null } = 'userId' in options ? options : {};

  let ok: boolean;
  let json: unknown;
  try {
    const response = await fetch(path, {
      method,
      ...(signal && { signal }),
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(userId !== null && { [USER_ID_HEADER]: userId }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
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
