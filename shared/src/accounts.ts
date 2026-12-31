import { z } from 'zod';
import { SUPPORTED_LOCALES } from './locales.ts';
import { PASSWORD_MAX_LENGTH, passwordSchema } from './passwords.ts';

export const NAME_MAX_LENGTH = 100;
/** The longest address that the email standards allow. */
export const EMAIL_MAX_LENGTH = 254;

/** The name of a person or a company. */
export const nameSchema = z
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

/** The code page sends this: POST /api/auth/sign-up/verify and /sign-in/verify */
export const verifyCodeRequestSchema = z.object({
  code: z.string().regex(/^[0-9]{6}$/),
});

/** POST /api/auth/password-reset. The answer never says whether the email has an account. */
export const passwordResetRequestSchema = z.object({
  email: emailSchema,
  /** The language of the page, for the email to an address without an account. */
  locale: localeSchema,
});

export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;

/** POST /api/auth/password-reset/verify: the code and the new password together (D153). */
export const confirmPasswordResetRequestSchema = verifyCodeRequestSchema.extend({
  password: passwordSchema,
});

export type ConfirmPasswordResetRequest = z.infer<typeof confirmPasswordResetRequestSchema>;

/** What sending a code answers: the seconds until the next one may be sent. */
export const codeSentResponseSchema = z.object({
  resendInSeconds: z.int().nonnegative(),
});

export type CodeSentResponse = z.infer<typeof codeSentResponseSchema>;

/** What the code page shows after a refresh. GET /api/auth/sign-up, /sign-in and /password-reset. */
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
    /** The company to open first, or null for somebody without one (UC08). */
    companyId: z.uuid().nullable(),
  }),
});

export type UserResponse = z.infer<typeof userResponseSchema>;

/**
 * A password that already exists. The rules for a new one are not used here: a wrong password is
 * simply wrong, and the answer must not say more than that.
 */
const existingPasswordSchema = z.string().normalize('NFKC').min(1).max(PASSWORD_MAX_LENGTH);

/** POST /api/auth/sign-in */
export const signInRequestSchema = z.object({
  email: emailSchema,
  password: existingPasswordSchema,
});

export type SignInRequest = z.infer<typeof signInRequestSchema>;

/** POST /api/auth/password, by a signed-in user (UC64). `password` is the new one. */
export const changePasswordRequestSchema = z.object({
  currentPassword: existingPasswordSchema,
  password: passwordSchema,
});

export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

/** A known device is signed in at once. A new one needs the emailed code first. */
export const signInResponseSchema = z.discriminatedUnion('status', [
  userResponseSchema.extend({ status: z.literal('signed_in') }),
  codeSentResponseSchema.extend({ status: z.literal('code_required') }),
]);

export type SignInResponse = z.infer<typeof signInResponseSchema>;

/** POST /api/auth/sign-out. Strict, so no other answer is taken for a sign-out that worked. */
export const signOutResponseSchema = z.strictObject({});

export type SignOutResponse = z.infer<typeof signOutResponseSchema>;

/**
 * The id of the user that a page was opened for, on requests that change data. The server answers
 * USER_CHANGED when somebody else is signed in by now (D147).
 */
export const USER_ID_HEADER = 'X-User-Id';

/** What a person can do (D35). Full-stack is only a name for the first two together. */
export const SPECIALTIES = ['frontend', 'backend', 'database', 'mobile'] as const;

export const specialtySchema = z.enum(SPECIALTIES);

export type Specialty = z.infer<typeof specialtySchema>;

/** PUT /api/profile. An empty list means "I don't code" (D134), so the list is required. */
export const saveProfileRequestSchema = z.object({
  name: nameSchema,
  specialties: z.array(specialtySchema),
});

export type SaveProfileRequest = z.infer<typeof saveProfileRequestSchema>;

/** GET and PUT /api/profile */
export const profileResponseSchema = userResponseSchema.extend({
  specialties: z.array(specialtySchema),
});

export type ProfileResponse = z.infer<typeof profileResponseSchema>;
