import { z } from 'zod';
import { SUPPORTED_LOCALES } from './locales.ts';
import { passwordSchema } from './passwords.ts';

export const NAME_MAX_LENGTH = 100;
/** The longest address that the email standards allow. */
export const EMAIL_MAX_LENGTH = 254;

const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(NAME_MAX_LENGTH)
  // A name is one line of text. PostgreSQL also refuses to store the character with number 0.
  .regex(/^\P{Cc}*$/u);

const emailSchema = z.string().trim().pipe(z.email().max(EMAIL_MAX_LENGTH));

const localeSchema = z.enum(SUPPORTED_LOCALES);

/** POST /api/auth/sign-up */
export const signUpRequestSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  locale: localeSchema,
});

export type SignUpRequest = z.infer<typeof signUpRequestSchema>;

/** The code page sends this: POST /api/auth/sign-up/verify */
export const verifyCodeRequestSchema = z.object({
  code: z.string().regex(/^[0-9]{6}$/),
});

/** What sending a code answers: the seconds until the next one may be sent. */
export const codeSentResponseSchema = z.object({
  resendInSeconds: z.int().nonnegative(),
});

export type CodeSentResponse = z.infer<typeof codeSentResponseSchema>;

/** What the code page shows after a refresh. GET /api/auth/sign-up: the open sign-up of this browser. */
export const openCodeResponseSchema = codeSentResponseSchema.extend({
  email: z.string(),
  /** The last email could not be sent, so the page must not say "We sent a code" (D142). */
  emailFailed: z.boolean(),
});

export type OpenCodeResponse = z.infer<typeof openCodeResponseSchema>;

/** The signed-in user, as the web app sees them. Facts only: the app picks the page (D133). */
export const userResponseSchema = z.object({
  user: z.object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    locale: localeSchema,
    profileCompleted: z.boolean(),
  }),
});

export type UserResponse = z.infer<typeof userResponseSchema>;
