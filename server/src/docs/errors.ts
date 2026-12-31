import type { ErrorCode, FieldError } from '@loopline/shared';
import { CODE_VALID_MINUTES } from '../email/code-email.ts';
import { LIMITS } from '../modules/accounts/limits.ts';
import { SESSION_VALID_MS } from '../modules/accounts/session-service.ts';
import { RESEND_AFTER_SECONDS } from '../modules/accounts/verification-code-service.ts';

/** From the code, so that this text cannot become wrong when a number changes. */
export const SESSION_DAYS = String(SESSION_VALID_MS / (24 * 60 * 60_000));
export const CODE_MINUTES = String(CODE_VALID_MINUTES);
export const CODE_TRIES = String(LIMITS.wrongTriesPerCode);
export const RESEND_SECONDS = String(RESEND_AFTER_SECONDS);

/** One error of a route, explained for the developer of an app. */
export type ErrorDoc = {
  code: ErrorCode;
  /** Only when it is not the usual status of the code. */
  status?: number;
  /** Why it happens. */
  why: string;
  /** What the app should do. */
  todo: string;
  /** For the example. */
  fields?: FieldError[];
  retryAfterSeconds?: number;
  invitedEmail?: string;
  company?: { id: string; name: string };
};

/** VALIDATION for a body with fields. `why` adds what is special about this route. */
export function wrongFields(example: FieldError, why = ''): ErrorDoc {
  return {
    code: 'VALIDATION',
    why: `A field broke a rule. \`fields\` names each one, for example \`${JSON.stringify(example)}\`. Broken JSON has no \`fields\`.${why === '' ? '' : ` ${why}`}`,
    todo: 'Show a message next to each field.',
    fields: [example],
  };
}

export const WRONG_CODE_FORMAT = wrongFields(
  { path: 'code', rule: 'invalid_format' },
  'A code that is not 6 digits is not checked, so it does not count as a wrong try.',
);

/** For a request that changes data but has no fields. */
export const NO_BODY: ErrorDoc = {
  code: 'VALIDATION',
  why: 'The request had a body that is not correct JSON. This request needs no body.',
  todo: 'Send no body.',
};

export const TOO_LARGE: ErrorDoc = {
  code: 'VALIDATION',
  status: 413,
  why: 'The body is over 100 KB.',
  todo: 'Send only the fields of this page.',
};

export const OTHER_SITE: ErrorDoc = {
  code: 'FORBIDDEN',
  why: 'The request came from another website. This is checked before anything else.',
  todo: 'A native app should not send the headers `Origin` or `Sec-Fetch-Site`.',
};

export const NOT_SIGNED_IN: ErrorDoc = {
  code: 'UNAUTHENTICATED',
  why: `There is no \`loopline_session\` cookie, or the session is over: after ${SESSION_DAYS} days, after signing out, or after the password was changed or reset on another device.`,
  todo: 'Open the sign-in screen.',
};

export const OTHER_USER: ErrorDoc = {
  code: 'USER_CHANGED',
  why: 'The id in `X-User-Id` is not the user of this session, because somebody else signed in since. Nothing was saved. It never happens without this header.',
  todo: 'Call `GET /api/auth/me`, and show the data of that person. Do not send the old form again.',
};

export const NOT_IN_COMPANY: ErrorDoc = {
  code: 'NOT_A_MEMBER',
  why: '`X-Company-Id` is missing or is not an id, there is no such company, or the user is not in it any more. The answer never says which.',
  todo: 'Call `GET /api/auth/me`. Open its `companyId`, or the "Create a company" screen when it is `null`.',
};

export const SERVER_FAILED: ErrorDoc = {
  code: 'INTERNAL',
  why: 'Something failed on the server.',
  todo: 'Offer to try again. Show `requestId` for support.',
};

/** Every route that needs a signed-in user. */
export const SIGNED_IN_ERRORS = [NOT_SIGNED_IN, OTHER_USER];

const WAIT = 'Wait `retryAfterSeconds`, then allow another try. Do not try again automatically.';

export function tooMany(why: string): ErrorDoc {
  return { code: 'TOO_MANY_ATTEMPTS', why, todo: WAIT, retryAfterSeconds: 1_260 };
}

/** The errors of checking a code, for sign-up, sign-in and password reset. */
export function codeErrors({ expiredToo = '' }: { expiredToo?: string } = {}): ErrorDoc[] {
  return [
    {
      code: 'CODE_INVALID',
      why: 'The code is wrong. An older code is also wrong once a newer one was sent.',
      todo: 'Say that the code is wrong, and let the person type it again.',
    },
    {
      code: 'CODE_EXPIRED',
      why: `The code cannot be used any more: it is older than ${CODE_MINUTES} minutes, it was used already, or it was typed wrong ${CODE_TRIES} times.${expiredToo}`,
      todo: 'Say that a new code is needed, and offer "Send again".',
    },
    tooMany(
      'Too many wrong codes from this network. Sign-up, sign-in and password reset count together. The code is then not checked, so a correct one gets the same answer.',
    ),
  ];
}

/** The errors of sending a code again. */
export const RESEND_ERRORS: ErrorDoc[] = [
  {
    code: 'RESEND_TOO_SOON',
    why: `The last code was sent less than ${RESEND_SECONDS} seconds ago. No new one was sent, and the last one still works.`,
    todo: 'Start the countdown again with `retryAfterSeconds`.',
    retryAfterSeconds: 42,
  },
  tooMany(
    'Too many requests to send a code again from this network, or too many emails to this address. Nothing was sent. Requests that came too soon count too, so keep the button off during the countdown.',
  ),
  {
    code: 'EMAIL_FAILED',
    why: 'The email could not be sent. The code before it does not work any more.',
    todo: 'Say that the email could not be sent, and offer "Send again". There is no wait.',
  },
];
