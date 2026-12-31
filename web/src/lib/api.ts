import {
  COMPANY_ID_HEADER,
  errorResponseSchema,
  USER_ID_HEADER,
  type ErrorCode,
  type ErrorResponse,
  type FieldError,
} from '@loopline/shared';
import type { z } from 'zod';

type ErrorDetails = ErrorResponse['error'];

/** A request that failed. It carries a code, and the screen turns it into text (G12). */
export class ApiError extends Error {
  override name = 'ApiError';
  readonly code: ErrorCode;
  readonly fields: FieldError[];
  readonly retryAfterSeconds: number | undefined;
  /** The company that the request was about. */
  readonly companyId: string | undefined;
  /** Of INVITATION_EMAIL_MISMATCH: the only email that can answer. */
  readonly invitedEmail: string | undefined;
  /** Of ALREADY_MEMBER, when the invited person is in the company already. */
  readonly company: ErrorDetails['company'];

  constructor(
    code: ErrorCode,
    details: {
      fields?: FieldError[] | undefined;
      retryAfterSeconds?: number | undefined;
      companyId?: string | undefined;
      invitedEmail?: string | undefined;
      company?: ErrorDetails['company'];
    } = {},
  ) {
    super(code);
    this.code = code;
    this.fields = details.fields ?? [];
    this.retryAfterSeconds = details.retryAfterSeconds;
    this.companyId = details.companyId;
    this.invitedEmail = details.invitedEmail;
    this.company = details.company;
  }
}

/** The rule that a field broke, when the server refused the form because of it. */
export function fieldRuleOf(error: Error | null, path: string): string | undefined {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION') return undefined;
  return error.fields.find((field) => field.path === path)?.rule;
}

type RequestOptions = { signal?: AbortSignal } & (
  | { method?: 'GET' }
  | {
      method: 'POST' | 'PUT';
      body?: unknown;
      /**
       * The user that the page was opened for, remembered since then and not read again when
       * sending. If somebody else signed in from another tab meanwhile, the server answers
       * USER_CHANGED and saves nothing (D147). Null only for signing up, in and out,
       * and for reading an invitation, which saves nothing. It must
       * always be written, so that no new form can forget it.
       */
      userId: string | null;
    }
);

/** The only addresses that are not about a company. */
type PersonalPath =
  | `/api/auth/${string}`
  | '/api/profile'
  | '/api/companies'
  | '/api/received-invitations'
  | `/api/received-invitations/${string}`;

/**
 * Sends a request and returns the answer, checked with `schema`. Throws an ApiError. No
 * connection, or an answer that is not ours, is INTERNAL: the user can only try again.
 *
 * Every other address needs `companyId`, the company in the address of the page. TypeScript
 * refuses a request that forgets it (D150).
 */
export function apiRequest<T>(
  schema: z.ZodType<T>,
  path: PersonalPath,
  options?: RequestOptions,
): Promise<T>;
export function apiRequest<T>(
  schema: z.ZodType<T>,
  path: `/api/${string}`,
  options: RequestOptions & { companyId: string },
): Promise<T>;
export async function apiRequest<T>(
  schema: z.ZodType<T>,
  path: `/api/${string}`,
  options: RequestOptions & { companyId?: string } = {},
): Promise<T> {
  const { method = 'GET', signal, companyId } = options;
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
        ...(companyId !== undefined && { [COMPANY_ID_HEADER]: companyId }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    ok = response.ok;
    json = await response.json();
  } catch (error) {
    // Stopped on purpose, for example because the page was closed.
    if (signal?.aborted) throw error;
    throw new ApiError('INTERNAL', { companyId });
  }

  if (ok) {
    const answer = schema.safeParse(json);
    if (answer.success) return answer.data;
  }
  const failure = errorResponseSchema.safeParse(json);
  if (failure.success) {
    throw new ApiError(failure.data.error.code, { ...failure.data.error, companyId });
  }
  throw new ApiError('INTERNAL', { companyId });
}
