import { z } from 'zod';

// The codes from docs/diagrams/use-case-descriptions.md: the common ones, then those of the use
// cases built so far. The server only ever sends a
// code; the client turns it into text in the reader's language (G12).
export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'PROJECT_ENDED',
  'STALE_STATE',
  'USER_CHANGED',
  'NOT_A_MEMBER',
  'INVALID_CREDENTIALS',
  'CODE_INVALID',
  'CODE_EXPIRED',
  'RESEND_TOO_SOON',
  'TOO_MANY_ATTEMPTS',
  'EMAIL_FAILED',
  'INTERNAL',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);

export type ErrorCode = z.infer<typeof errorCodeSchema>;

// `rule` is a stable machine name such as 'too_small', so the client can pick the message.
export const fieldErrorSchema = z.object({
  path: z.string(),
  rule: z.string(),
});

export type FieldError = z.infer<typeof fieldErrorSchema>;

export const errorResponseSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    requestId: z.string(),
    fields: z.array(fieldErrorSchema).optional(),
    /** How long to wait before trying again. Seconds, because the user's clock may be wrong. */
    retryAfterSeconds: z.int().positive().optional(),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
