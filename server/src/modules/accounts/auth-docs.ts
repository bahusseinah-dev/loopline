import {
  changePasswordRequestSchema,
  codeSentResponseSchema,
  confirmPasswordResetRequestSchema,
  openCodeResponseSchema,
  passwordResetRequestSchema,
  signInRequestSchema,
  signInResponseSchema,
  signOutResponseSchema,
  signUpRequestSchema,
  userResponseSchema,
  verifyCodeRequestSchema,
} from '@loopline/shared';
import type { AnswerDoc, RouteDoc } from '../../docs/document.ts';
import {
  codeErrors,
  NO_BODY,
  OTHER_SITE,
  RESEND_ERRORS,
  RESEND_SECONDS,
  SERVER_FAILED,
  SESSION_DAYS,
  SIGNED_IN_ERRORS,
  TOO_LARGE,
  tooMany,
  WRONG_CODE_FORMAT,
  wrongFields,
  type ErrorDoc,
} from '../../docs/errors.ts';
import { NEW_USER, READY_USER } from '../../docs/examples.ts';

/** The cookie of an attempt is missing, or its hour is over. */
function noAttempt(what: string, screen: string): ErrorDoc {
  return {
    code: 'NOT_FOUND',
    why: `There is no open ${what} on this device. The cookie is missing, or more than 1 hour passed.`,
    todo: `Go back to the ${screen}. If it happens right after the first request, the app does not save the cookies.`,
  };
}

const NO_SIGN_UP = noAttempt('sign-up', 'sign-up form');
const NO_SIGN_IN: ErrorDoc = {
  code: 'NOT_FOUND',
  why: 'There is no open sign-in on this device. The cookie is missing, more than 1 hour passed, or the password was changed or reset meanwhile.',
  todo: 'Go back to the sign-in form. If it happens right after the first request, the app does not save the cookies.',
};
const NO_RESET = noAttempt('password reset', '"Forgot password" form');

const codeSent = (text: string): AnswerDoc => ({
  status: 200,
  title: 'the code was sent',
  text,
  schema: codeSentResponseSchema,
  examples: { sent: { resendInSeconds: 60 } },
});

const codeSentAgain = codeSent(
  'Start the countdown again. Only the newest code works from now on.',
);

const codeScreen = (what: string): AnswerDoc => ({
  status: 200,
  title: `the ${what} is still open`,
  text: 'Show the code screen with this email. Start the countdown at `resendInSeconds`.',
  schema: openCodeResponseSchema,
  examples: {
    'A code was sent': { email: 'sara@example.com', resendInSeconds: 25, emailFailed: false },
    'The email failed': { email: 'sara@example.com', resendInSeconds: 0, emailFailed: true },
  },
});

const signedInCookies = (name: string) =>
  `needs \`${name}\`. Sets \`loopline_session\` (${SESSION_DAYS} days) and \`loopline_device\` (1 year), and removes \`${name}\`. If somebody was signed in on this device, their session ends.`;

const emailFailed = (what: string): ErrorDoc => ({
  code: 'EMAIL_FAILED',
  why: `The email could not be sent. The ${what} is saved and the cookie is set.`,
  todo: 'Open the code screen and offer "Send again". There is no wait.',
});

export const authDocs: RouteDoc[] = [
  {
    method: 'post',
    path: '/api/auth/sign-up',
    tag: 'Sign up',
    summary: 'Start a new account',
    description:
      'Call this when a person sends the sign-up form. It emails them a 6-digit code. The account does not exist until the code is confirmed.',
    access: 'anyone',
    cookies: 'sets `loopline_sign_up` (1 hour). Keep it, because the next requests need it.',
    body: signUpRequestSchema,
    answers: [
      codeSent(
        'Open the code screen and show a countdown: a new code can be requested after this many seconds.\n\nThe answer is the same when the email already has an account. The email then tells its owner so, and contains no code. Do not tell the person that the email is free or taken.',
      ),
    ],
    errors: [
      wrongFields({ path: 'password', rule: 'too_common' }),
      TOO_LARGE,
      OTHER_SITE,
      tooMany(
        'Too many sign-ups from this network, or too many emails to this address. Nothing was saved or sent. Forms with a wrong field count too, so check the fields in the app first.',
      ),
      emailFailed('sign-up'),
      SERVER_FAILED,
    ],
    next: '`POST /api/auth/sign-up/verify` with the code. If no email arrives, `POST /api/auth/sign-up/resend`.',
  },
  {
    method: 'get',
    path: '/api/auth/sign-up',
    tag: 'Sign up',
    summary: 'Continue a sign-up that waits for its code',
    description:
      'Says whether a sign-up on this device still waits for its code. Call it when the app was closed on the code screen and opens again. It sends no email and changes nothing.',
    access: 'anyone',
    cookies: 'needs `loopline_sign_up`.',
    answers: [codeScreen('sign-up')],
    errors: [NO_SIGN_UP, SERVER_FAILED],
    next: '`POST /api/auth/sign-up/verify` with the code, or `POST /api/auth/sign-up/resend` for a new one.',
  },
  {
    method: 'post',
    path: '/api/auth/sign-up/verify',
    tag: 'Sign up',
    summary: 'Confirm the code and create the account',
    description:
      'Call this when the person types the code from the email. A correct code creates the account and signs the person in. They do not sign in again.',
    access: 'anyone',
    cookies: signedInCookies('loopline_sign_up'),
    body: verifyCodeRequestSchema,
    answers: [
      {
        status: 200,
        title: 'the account was created',
        text: 'The person is signed in. A new person has no company and no saved profile.',
        schema: userResponseSchema,
        examples: { created: { user: NEW_USER } },
      },
    ],
    errors: [
      WRONG_CODE_FORMAT,
      ...codeErrors({
        expiredToo:
          ' Also when an account with this email was created meanwhile, for example on another device.',
      }),
      NO_SIGN_UP,
      TOO_LARGE,
      OTHER_SITE,
      SERVER_FAILED,
    ],
    next: '`POST /api/companies`, because `companyId` is `null`. After it `PUT /api/profile`, because `profileCompleted` is `false`.',
  },
  {
    method: 'post',
    path: '/api/auth/sign-up/resend',
    tag: 'Sign up',
    summary: 'Send the sign-up code again',
    description:
      'Emails a new code for the sign-up on this device. Call it when the person presses "Send again". The old code does not work any more.',
    access: 'anyone',
    cookies: 'needs `loopline_sign_up`. Its hour does not start again.',
    answers: [codeSentAgain],
    errors: [NO_SIGN_UP, ...RESEND_ERRORS, NO_BODY, TOO_LARGE, OTHER_SITE, SERVER_FAILED],
    next: '`POST /api/auth/sign-up/verify` with the new code.',
  },
  {
    method: 'post',
    path: '/api/auth/sign-in',
    tag: 'Sign in',
    summary: 'Sign in',
    description:
      'Checks the email and the password. Call it when a person sends the sign-in form. There are **two** successful answers, so always read `status`:\n\n- On a device that this person used before, they are signed in at once.\n- On a new device, a 6-digit code goes to their email, and they are signed in after confirming it.',
    access: 'anyone',
    cookies: `reads \`loopline_device\`. With \`signed_in\`: sets \`loopline_session\` (${SESSION_DAYS} days) and \`loopline_device\` (1 year), and if somebody was signed in on this device, their session ends. With \`code_required\`: sets \`loopline_sign_in\` (1 hour).`,
    body: signInRequestSchema,
    answers: [
      {
        status: 200,
        title: 'the password is correct',
        text: `With \`signed_in\`, open the app. With \`code_required\`, open the code screen. \`resendInSeconds\` can be under ${RESEND_SECONDS}: a code was sent a moment ago, no new email was sent, and that code still works.`,
        schema: signInResponseSchema,
        examples: {
          'A known device': { status: 'signed_in', user: READY_USER },
          'A new device': { status: 'code_required', resendInSeconds: 60 },
        },
      },
    ],
    errors: [
      {
        code: 'INVALID_CREDENTIALS',
        why: 'The email or the password is wrong. The answer never says which one, and it is the same for an email without an account.',
        todo: 'Say "Wrong email or password", and offer "Forgot password".',
      },
      wrongFields({ path: 'email', rule: 'invalid_format' }),
      TOO_LARGE,
      OTHER_SITE,
      tooMany(
        'Too many wrong passwords from this network, for this email, or on this device. The password is then not checked, so a correct one gets the same answer. Also, after a correct password on a new device: too many emails with a code. Nothing was sent.',
      ),
      {
        code: 'EMAIL_FAILED',
        why: 'Only on a new device: the password is correct, but the email with the code could not be sent. The sign-in is saved and the cookie `loopline_sign_in` is set.',
        todo: 'Open the code screen and offer "Send again". There is no wait.',
      },
      SERVER_FAILED,
    ],
    next: 'With `code_required`: `POST /api/auth/sign-in/verify`. With `signed_in`: `POST /api/companies` when `companyId` is `null`, `PUT /api/profile` when `profileCompleted` is `false`, and otherwise `GET /api/company`.',
  },
  {
    method: 'get',
    path: '/api/auth/sign-in',
    tag: 'Sign in',
    summary: 'Continue a sign-in that waits for its code',
    description:
      'Says whether a sign-in on this device still waits for its code. Call it when the app was closed on the code screen and opens again. It sends no email and changes nothing.',
    access: 'anyone',
    cookies: 'needs `loopline_sign_in`.',
    answers: [codeScreen('sign-in')],
    errors: [NO_SIGN_IN, SERVER_FAILED],
    next: '`POST /api/auth/sign-in/verify` with the code, or `POST /api/auth/sign-in/resend` for a new one.',
  },
  {
    method: 'post',
    path: '/api/auth/sign-in/verify',
    tag: 'Sign in',
    summary: 'Confirm the code of a new device',
    description:
      'Call this when the person types the code from the email. A correct code signs them in. The device is known from now on, so the next sign-in here needs no code.',
    access: 'anyone',
    cookies: signedInCookies('loopline_sign_in'),
    body: verifyCodeRequestSchema,
    answers: [
      {
        status: 200,
        title: 'the person is signed in',
        text: 'Choose the next screen from `companyId` and `profileCompleted`, as "Start here" explains.',
        schema: userResponseSchema,
        examples: { 'signed in': { user: READY_USER } },
      },
    ],
    errors: [WRONG_CODE_FORMAT, ...codeErrors(), NO_SIGN_IN, TOO_LARGE, OTHER_SITE, SERVER_FAILED],
    next: '`POST /api/companies` when `companyId` is `null`, `PUT /api/profile` when `profileCompleted` is `false`, and otherwise `GET /api/company`.',
  },
  {
    method: 'post',
    path: '/api/auth/sign-in/resend',
    tag: 'Sign in',
    summary: 'Send the sign-in code again',
    description:
      'Emails a new code for the sign-in on this device. Call it when the person presses "Send again". The old code does not work any more.',
    access: 'anyone',
    cookies: 'needs `loopline_sign_in`. Its hour does not start again.',
    answers: [codeSentAgain],
    errors: [NO_SIGN_IN, ...RESEND_ERRORS, NO_BODY, TOO_LARGE, OTHER_SITE, SERVER_FAILED],
    next: '`POST /api/auth/sign-in/verify` with the new code.',
  },
  {
    method: 'get',
    path: '/api/auth/me',
    tag: 'Session',
    summary: 'Who is signed in',
    description:
      'Returns the signed-in person. Call it each time the app opens, to choose the first screen, and after `USER_CHANGED` or `NOT_A_MEMBER`. It changes nothing, and it does not make the session longer.',
    access: 'signed-in',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'somebody is signed in',
        text: 'Keep `user.id` for `X-User-Id` and `user.companyId` for `X-Company-Id`.',
        schema: userResponseSchema,
        examples: {
          'With a company': { user: READY_USER },
          'Right after signing up': { user: NEW_USER },
        },
      },
    ],
    errors: [...SIGNED_IN_ERRORS, SERVER_FAILED],
    next: '`POST /api/companies` when `companyId` is `null`, `PUT /api/profile` when `profileCompleted` is `false`, and otherwise `GET /api/company`.',
  },
  {
    method: 'post',
    path: '/api/auth/sign-out',
    tag: 'Session',
    summary: 'Sign out',
    description:
      'Ends the session of this device. Other devices stay signed in. Call it when the person presses "Sign out".\n\nIt also succeeds when nobody is signed in, so there is no `UNAUTHENTICATED`: the person already has what they wanted.',
    access: 'anyone',
    cookies:
      'removes `loopline_session`, `loopline_sign_up`, `loopline_sign_in` and `loopline_password_reset`. `loopline_device` stays, so the next sign-in here needs no code.',
    answers: [
      {
        status: 200,
        title: 'nobody is signed in on this device now',
        text: 'The answer is an empty object. Forget all data that the app loaded, and open the sign-in screen.',
        schema: signOutResponseSchema,
        examples: { 'signed out': {} },
      },
    ],
    errors: [
      NO_BODY,
      TOO_LARGE,
      OTHER_SITE,
      {
        code: 'INTERNAL',
        why: 'Something failed on the server. The person is **still signed in**, and the cookies stay.',
        todo: 'Do not say that the person is signed out, also when there is no connection. Offer to try again.',
      },
    ],
    next: '`POST /api/auth/sign-in` when somebody signs in again.',
  },
  {
    method: 'post',
    path: '/api/auth/password-reset',
    tag: 'Password',
    summary: 'Start resetting a forgotten password',
    description:
      'Emails a 6-digit code to a person who forgot their password. Call it when they send the "Forgot password" form. The old password still works until the code is confirmed.',
    access: 'anyone',
    cookies: 'sets `loopline_password_reset` (1 hour). Keep it, because the next requests need it.',
    body: passwordResetRequestSchema,
    answers: [
      codeSent(
        'Open a screen for the code and the new password, with a countdown.\n\nThe answer is the same when the email has no account. The email then says so, and contains no code. Say "If there is an account, we sent a code", and never that the email is unknown.',
      ),
    ],
    errors: [
      wrongFields({ path: 'email', rule: 'invalid_format' }),
      TOO_LARGE,
      OTHER_SITE,
      tooMany(
        'Too many password resets from this network, or too many emails to this address. Nothing was saved or sent. Forms with a wrong field count too, so check the fields in the app first.',
      ),
      emailFailed('password reset'),
      SERVER_FAILED,
    ],
    next: '`POST /api/auth/password-reset/verify` with the code and the new password. If no email arrives, `POST /api/auth/password-reset/resend`.',
  },
  {
    method: 'get',
    path: '/api/auth/password-reset',
    tag: 'Password',
    summary: 'Continue a password reset that waits for its code',
    description:
      'Says whether a password reset on this device still waits for its code. Call it when the app was closed on the code screen and opens again. It sends no email and changes nothing. It does not say whether the email has an account.',
    access: 'anyone',
    cookies: 'needs `loopline_password_reset`.',
    answers: [codeScreen('password reset')],
    errors: [NO_RESET, SERVER_FAILED],
    next: '`POST /api/auth/password-reset/verify` with the code and the new password, or `POST /api/auth/password-reset/resend` for a new code.',
  },
  {
    method: 'post',
    path: '/api/auth/password-reset/verify',
    tag: 'Password',
    summary: 'Confirm the code and save the new password',
    description:
      'Call this when the person sends the code and their new password. Both go in **one** request. A correct code saves the password and signs the person in on this device.\n\nThey are signed out on all other devices, and each of those needs a code at the next sign-in. An email tells them that the password was changed.',
    access: 'anyone',
    cookies: signedInCookies('loopline_password_reset'),
    body: confirmPasswordResetRequestSchema,
    answers: [
      {
        status: 200,
        title: 'the new password was saved',
        text: 'The person is signed in. Choose the next screen from `companyId` and `profileCompleted`, as "Start here" explains.',
        schema: userResponseSchema,
        examples: { saved: { user: READY_USER } },
      },
    ],
    errors: [
      wrongFields(
        { path: 'password', rule: 'too_common' },
        'The fields are checked before the code, so a weak password does not count as a wrong try.',
      ),
      ...codeErrors(),
      NO_RESET,
      TOO_LARGE,
      OTHER_SITE,
      SERVER_FAILED,
    ],
    next: '`POST /api/companies` when `companyId` is `null`, `PUT /api/profile` when `profileCompleted` is `false`, and otherwise `GET /api/company`.',
  },
  {
    method: 'post',
    path: '/api/auth/password-reset/resend',
    tag: 'Password',
    summary: 'Send the password reset code again',
    description:
      'Emails a new code for the password reset on this device. Call it when the person presses "Send again". The old code does not work any more.',
    access: 'anyone',
    cookies: 'needs `loopline_password_reset`. Its hour does not start again.',
    answers: [codeSentAgain],
    errors: [NO_RESET, ...RESEND_ERRORS, NO_BODY, TOO_LARGE, OTHER_SITE, SERVER_FAILED],
    next: '`POST /api/auth/password-reset/verify` with the new code and the new password.',
  },
  {
    method: 'post',
    path: '/api/auth/password',
    tag: 'Password',
    summary: 'Change my password',
    description:
      'Saves a new password for a signed-in person who knows the current one. No code is needed. Call it from the profile screen.\n\nThis device stays signed in. All others are signed out, and each of them needs a code at the next sign-in. An email tells the person that the password was changed. Somebody who forgot the current password signs out and resets it.',
    access: 'signed-in',
    cookies: `needs \`loopline_session\`. Sets a **new** \`loopline_session\` (${SESSION_DAYS} days) and \`loopline_device\` (1 year). The old session ends after 1 minute, so the app has to save the new cookies.`,
    body: changePasswordRequestSchema,
    answers: [
      {
        status: 200,
        title: 'the new password was saved',
        text: 'The person stays signed in. Say that the other devices were signed out.',
        schema: userResponseSchema,
        examples: { saved: { user: READY_USER } },
      },
    ],
    errors: [
      {
        code: 'INVALID_CREDENTIALS',
        why: 'The current password is wrong, or it was changed at the same moment on another device. The person stays signed in.',
        todo: 'Show a message next to the current password. Do not open the sign-in screen.',
      },
      wrongFields(
        { path: 'password', rule: 'same_as_current' },
        'The new password is checked first, so a weak one does not count as a wrong password.',
      ),
      TOO_LARGE,
      ...SIGNED_IN_ERRORS,
      OTHER_SITE,
      tooMany(
        'Too many wrong passwords for this account, or from this network. The password is then not checked, so a correct one gets the same answer.',
      ),
      SERVER_FAILED,
    ],
    next: 'Nothing. The next request sends the new cookies.',
  },
];
