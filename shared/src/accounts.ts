import { z } from 'zod';
import { SUPPORTED_LOCALES } from './locales.ts';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordSchema } from './passwords.ts';

export const NAME_MAX_LENGTH = 100;
/** The longest address that the email standards allow. */
export const EMAIL_MAX_LENGTH = 254;

// `.meta()` changes no rule. It holds what the API documentation says about a field (D156), and
// has to come last: a rule after it would make a new schema without it.

/** The name of a person or a company. */
export const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(NAME_MAX_LENGTH)
  // A name is one line of text. PostgreSQL also refuses to store the character with number 0.
  .regex(/^\P{Cc}*$/u);

export const NAME_RULES = `1 to ${String(NAME_MAX_LENGTH)} characters on one line. Spaces at both ends are removed.`;

const personNameSchema = nameSchema.meta({
  description: `The person's name. ${NAME_RULES}`,
  example: 'Sara Ali',
});

export const emailSchema = z
  .string()
  .trim()
  .pipe(z.email().max(EMAIL_MAX_LENGTH))
  .meta({
    description: `A valid email address, up to ${String(EMAIL_MAX_LENGTH)} characters. Spaces at both ends are removed.`,
    example: 'sara@example.com',
  });

const localeSchema = z.enum(SUPPORTED_LOCALES);

const emailLocaleSchema = localeSchema.meta({
  description: '`ar` or `en`: the language of the emails. Send the language that the app shows.',
  example: 'en',
});

const newPasswordSchema = passwordSchema.meta({
  description: `The new password. ${String(PASSWORD_MIN_LENGTH)} to ${String(PASSWORD_MAX_LENGTH)} characters of any kind. Common passwords are refused.`,
  example: 'camel under the moon',
});

/** POST /api/auth/sign-up */
export const signUpRequestSchema = z.object({
  name: personNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
  locale: emailLocaleSchema,
});

export type SignUpRequest = z.infer<typeof signUpRequestSchema>;

/** The code page sends this: POST /api/auth/sign-up/verify and /sign-in/verify */
export const verifyCodeRequestSchema = z.object({
  code: z
    .string()
    .regex(/^[0-9]{6}$/)
    .meta({
      description:
        'The code from the email: exactly 6 digits, as text, because it can start with 0. Only the newest code works.',
      example: '042917',
    }),
});

/** POST /api/auth/password-reset. The answer never says whether the email has an account. */
export const passwordResetRequestSchema = z.object({
  email: emailSchema,
  locale: localeSchema.meta({
    description:
      '`ar` or `en`: the language that the app shows. It is used only when the email has no account. An account gets the email in its own language.',
    example: 'en',
  }),
});

export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;

/** POST /api/auth/password-reset/verify: the code and the new password together (D153). */
export const confirmPasswordResetRequestSchema = verifyCodeRequestSchema.extend({
  password: newPasswordSchema,
});

export type ConfirmPasswordResetRequest = z.infer<typeof confirmPasswordResetRequestSchema>;

/** What sending a code answers: the seconds until the next one may be sent. */
export const codeSentResponseSchema = z.object({
  resendInSeconds: z.int().nonnegative().meta({
    description: 'How many seconds to wait before another code can be requested. 0: no wait.',
    example: 60,
  }),
});

export type CodeSentResponse = z.infer<typeof codeSentResponseSchema>;

/** What the code page shows after a refresh. GET /api/auth/sign-up, /sign-in and /password-reset. */
export const openCodeResponseSchema = codeSentResponseSchema.extend({
  email: z.string().meta({
    description: 'The address that the code belongs to. Show it on the code screen.',
    example: 'sara@example.com',
  }),
  emailFailed: z.boolean().meta({
    description:
      '`true` when the last email could not be sent. Then do not say "We sent a code": offer "Send again" (D142).',
    example: false,
  }),
});

export type OpenCodeResponse = z.infer<typeof openCodeResponseSchema>;

/** The signed-in user, as the web app sees them. Facts only: the app picks the page (D133). */
export const userResponseSchema = z.object({
  user: z.object({
    id: z.uuid().meta({
      description: "The user's id. Send it in the header `X-User-Id`.",
      example: '0197a3c2-5b7e-7c41-9d02-3f6a8e1b4c55',
    }),
    name: z.string().meta({ description: "The person's name.", example: 'Sara Ali' }),
    email: z.string().meta({ description: "The account's email.", example: 'sara@example.com' }),
    locale: localeSchema.meta({
      description: "`ar` or `en`: the language of this person's emails.",
      example: 'en',
    }),
    profileCompleted: z.boolean().meta({
      description:
        '`false` until the person saves their profile for the first time. Then open the profile screen, but only after they have a company.',
      example: false,
    }),
    companyId: z.uuid().nullable().meta({
      description:
        'The company to open first. Send it in the header `X-Company-Id`. `null`: the person has no company yet, so show their invitations from `GET /api/received-invitations`, or the "Create a company" screen when there is none (UC08).',
      example: null,
    }),
  }),
});

export type UserResponse = z.infer<typeof userResponseSchema>;

/**
 * A password that already exists. The rules for a new one are not used here: a wrong password is
 * simply wrong, and the answer must not say more than that.
 */
const existingPasswordSchema = z.string().normalize('NFKC').min(1).max(PASSWORD_MAX_LENGTH);

const EXISTING_PASSWORD_RULES = `1 to ${String(PASSWORD_MAX_LENGTH)} characters. Do not check the rules for a new password here.`;

/** POST /api/auth/sign-in */
export const signInRequestSchema = z.object({
  email: emailSchema,
  password: existingPasswordSchema.meta({
    description: `The account's password. ${EXISTING_PASSWORD_RULES}`,
    example: 'camel under the moon',
  }),
});

export type SignInRequest = z.infer<typeof signInRequestSchema>;

/** POST /api/auth/password, by a signed-in user (UC64). `password` is the new one. */
export const changePasswordRequestSchema = z.object({
  currentPassword: existingPasswordSchema.meta({
    description: `The password that the person has now. ${EXISTING_PASSWORD_RULES}`,
    example: 'camel under the moon',
  }),
  password: passwordSchema.meta({
    description: `The new password. ${String(PASSWORD_MIN_LENGTH)} to ${String(PASSWORD_MAX_LENGTH)} characters of any kind. Common passwords are refused, and so is the current one.`,
    example: 'seven green lanterns',
  }),
});

export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

/** A known device is signed in at once. A new one needs the emailed code first. */
export const signInResponseSchema = z.discriminatedUnion('status', [
  userResponseSchema.extend({
    status: z.literal('signed_in').meta({
      description: '`signed_in`: this device is known, and the person is signed in.',
      example: 'signed_in',
    }),
  }),
  codeSentResponseSchema.extend({
    status: z.literal('code_required').meta({
      description:
        '`code_required`: this device is new. Nobody is signed in until the code is confirmed.',
      example: 'code_required',
    }),
  }),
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
  name: personNameSchema,
  specialties: z.array(specialtySchema).meta({
    description:
      'What the person can do: any of `frontend`, `backend`, `database`, `mobile`. An empty list means "I don\'t code". The list must always be sent. The same value twice is saved once (D134).',
    example: ['frontend', 'mobile'],
  }),
});

export type SaveProfileRequest = z.infer<typeof saveProfileRequestSchema>;

/** GET and PUT /api/profile */
export const profileResponseSchema = userResponseSchema.extend({
  specialties: z.array(specialtySchema).meta({
    description:
      'Always in the order `frontend`, `backend`, `database`, `mobile`. An empty list with `profileCompleted: true` means "I don\'t code". With `false`, the person was not asked yet.',
    example: ['frontend', 'mobile'],
  }),
});

export type ProfileResponse = z.infer<typeof profileResponseSchema>;
