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
  'ALREADY_MEMBER',
  'ALREADY_GRANTED',
  'LAST_CEO',
  'INVITATION_PENDING',
  'INVITATION_EMAIL_MISMATCH',
  'INVITATION_EXPIRED',
  'INVITATION_CANCELLED',
  'INVITATION_ALREADY_ANSWERED',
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
  path: z.string().meta({
    description: 'The name of the field, as in the request.',
    example: 'password',
  }),
  rule: z.string().meta({
    description: 'The rule that it broke. "Start here" lists them.',
    example: 'too_small',
  }),
});

export type FieldError = z.infer<typeof fieldErrorSchema>;

export const errorResponseSchema = z.object({
  error: z.object({
    code: errorCodeSchema.meta({
      description: 'What went wrong. The app turns it into text in the language of the person.',
      example: 'VALIDATION',
    }),
    requestId: z.string().meta({
      description: 'The number of this request. The log of the server has the same one.',
      example: '7b0c3f0e-4a55-4f3f-9a59-0c1c7c1f2a11',
    }),
    fields: z.array(fieldErrorSchema).optional().meta({
      description: 'Only with `VALIDATION`: the fields that are wrong.',
    }),
    // Seconds and not a time, because the user's clock may be wrong.
    retryAfterSeconds: z.int().positive().optional().meta({
      description:
        'Only with `RESEND_TOO_SOON` and `TOO_MANY_ATTEMPTS`: how many seconds to wait before trying again.',
      example: 42,
    }),
    invitedEmail: z.string().optional().meta({
      description: 'Only with `INVITATION_EMAIL_MISMATCH`: the email that was invited.',
      example: 'omar@example.com',
    }),
    company: z
      .object({
        id: z.uuid().meta({
          description: "The company's id.",
          example: '0197a3c9-e210-7d8b-8a4f-6b1c2d3e4f50',
        }),
        name: z.string().meta({ description: "The company's name.", example: 'Nasaq Software' }),
      })
      .optional()
      .meta({
        description:
          'Only with `ALREADY_MEMBER` for the signed-in person themselves: the company that they are in.',
      }),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
