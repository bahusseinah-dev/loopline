import {
  changePasswordRequestSchema,
  confirmPasswordResetRequestSchema,
  passwordResetRequestSchema,
  signInRequestSchema,
  signUpRequestSchema,
  verifyCodeRequestSchema,
  type CodeSentResponse,
  type OpenCodeResponse,
  type SignInResponse,
  type SignOutResponse,
} from '@loopline/shared';
import { Router, type Request, type Response } from 'express';
import { AppError } from '../../errors.ts';
import { createIpLimit } from '../../middleware/ip-limit.ts';
import { parseBody } from '../../parse-body.ts';
import {
  createAuthCookies,
  deviceCookieValue,
  readAuthCookie,
  readDeviceTokens,
} from './auth-cookies.ts';
import { LIMITS, type Limits } from './limits.ts';
import { createRequireUser, currentUser } from './require-user.ts';
import type { PasswordChangeService } from './password-change-service.ts';
import type { PasswordResetService } from './password-reset-service.ts';
import type { SessionService } from './session-service.ts';
import type { SignInService } from './sign-in-service.ts';
import type { SignUpService } from './sign-up-service.ts';
import { userResponse } from './user-response.ts';

/** The token of the sign-up, sign-in or password reset that waits for its code. */
function attemptToken(
  req: Request,
  name: 'loopline_sign_up' | 'loopline_sign_in' | 'loopline_password_reset',
): string {
  const token = readAuthCookie(req, name);
  // The same answer as for an attempt that is over: the app goes back to the form.
  if (token === undefined) throw new AppError('NOT_FOUND');
  return token;
}

/** Everything under /api/auth. */
export function createAuthRouter(options: {
  signUp: SignUpService;
  signIn: SignInService;
  passwordReset: PasswordResetService;
  passwordChange: PasswordChangeService;
  sessions: SessionService;
  secureCookies: boolean;
  limits?: Limits;
}): Router {
  const { signUp, signIn, passwordReset, passwordChange, sessions, limits = LIMITS } = options;
  const cookies = createAuthCookies({ secure: options.secureCookies });
  const router = Router();
  const requireUser = createRequireUser(sessions);

  /** Signs this browser in. The device cookie starts a new year each time. */
  function setSignedIn(
    req: Request,
    res: Response,
    tokens: { sessionToken: string; deviceToken: string },
  ): void {
    cookies.set(res, 'loopline_session', tokens.sessionToken);
    const device = deviceCookieValue(tokens.deviceToken, readDeviceTokens(req));
    cookies.set(res, 'loopline_device', device);
  }

  // All three share the two limits for codes: another form gives no new guesses.
  const limitSignUps = createIpLimit(limits.signUpsPerIp);
  const limitPasswordResets = createIpLimit(limits.passwordResetsPerIp);
  const limitResends = createIpLimit(limits.resendsPerIp);
  const limitFailedChecks = createIpLimit(limits.failedCodeChecksPerIp, {
    onlyErrors: ['CODE_INVALID', 'CODE_EXPIRED'],
  });
  // Shared by signing in and changing the password, for the same reason.
  const limitWrongPasswords = createIpLimit(limits.wrongPasswordsPerIp, {
    onlyErrors: ['INVALID_CREDENTIALS'],
  });

  router.post('/sign-up', limitSignUps, async (req, res) => {
    const { token, send } = await signUp.startSignUp(parseBody(signUpRequestSchema, req.body));
    // Before sending: after EMAIL_FAILED the browser needs the cookie to try again.
    cookies.set(res, 'loopline_sign_up', token);
    res.json((await send()) satisfies CodeSentResponse);
  });

  // Lets the code page survive a refresh.
  router.get('/sign-up', async (req, res) => {
    res.json(
      (await signUp.findOpenSignUp(
        attemptToken(req, 'loopline_sign_up'),
      )) satisfies OpenCodeResponse,
    );
  });

  router.post('/sign-up/verify', limitFailedChecks, async (req, res) => {
    const token = attemptToken(req, 'loopline_sign_up');
    const { code } = parseBody(verifyCodeRequestSchema, req.body);
    const { user, ...tokens } = await signUp.confirmSignUp({
      token,
      code,
      oldSessionToken: readAuthCookie(req, 'loopline_session'),
    });
    setSignedIn(req, res, tokens);
    cookies.clear(res, 'loopline_sign_up');
    res.json(userResponse(user));
  });

  router.post('/sign-up/resend', limitResends, async (req, res) => {
    res.json(
      (await signUp.resendSignUpCode(
        attemptToken(req, 'loopline_sign_up'),
      )) satisfies CodeSentResponse,
    );
  });

  router.post('/sign-in', limitWrongPasswords, async (req, res) => {
    const result = await signIn.startSignIn({
      ...parseBody(signInRequestSchema, req.body),
      deviceTokens: readDeviceTokens(req),
      oldSessionToken: readAuthCookie(req, 'loopline_session'),
    });
    if (result.status === 'signed_in') {
      setSignedIn(req, res, result);
      cookies.clear(res, 'loopline_sign_in');
      res.json({ status: 'signed_in', ...userResponse(result.user) } satisfies SignInResponse);
      return;
    }
    // Before sending, as in sign-up: after EMAIL_FAILED the browser needs the cookie.
    cookies.set(res, 'loopline_sign_in', result.token);
    const { resendInSeconds } = await result.send();
    res.json({ status: 'code_required', resendInSeconds } satisfies SignInResponse);
  });

  router.get('/sign-in', async (req, res) => {
    const token = attemptToken(req, 'loopline_sign_in');
    res.json((await signIn.findOpenSignIn(token)) satisfies OpenCodeResponse);
  });

  router.post('/sign-in/verify', limitFailedChecks, async (req, res) => {
    const token = attemptToken(req, 'loopline_sign_in');
    const { code } = parseBody(verifyCodeRequestSchema, req.body);
    const { user, ...tokens } = await signIn.confirmSignIn({
      token,
      code,
      oldSessionToken: readAuthCookie(req, 'loopline_session'),
    });
    setSignedIn(req, res, tokens);
    cookies.clear(res, 'loopline_sign_in');
    res.json(userResponse(user));
  });

  router.post('/sign-in/resend', limitResends, async (req, res) => {
    const token = attemptToken(req, 'loopline_sign_in');
    res.json((await signIn.resendSignInCode(token)) satisfies CodeSentResponse);
  });

  // Nothing in these answers may say whether the email has an account (D153).
  router.post('/password-reset', limitPasswordResets, async (req, res) => {
    const { token, send } = await passwordReset.startPasswordReset(
      parseBody(passwordResetRequestSchema, req.body),
    );
    // Before sending, as in sign-up: after EMAIL_FAILED the browser needs the cookie.
    cookies.set(res, 'loopline_password_reset', token);
    res.json((await send()) satisfies CodeSentResponse);
  });

  router.get('/password-reset', async (req, res) => {
    const token = attemptToken(req, 'loopline_password_reset');
    res.json((await passwordReset.findOpenPasswordReset(token)) satisfies OpenCodeResponse);
  });

  router.post('/password-reset/verify', limitFailedChecks, async (req, res) => {
    const token = attemptToken(req, 'loopline_password_reset');
    const { user, tellOwner, ...tokens } = await passwordReset.confirmPasswordReset({
      ...parseBody(confirmPasswordResetRequestSchema, req.body),
      token,
      oldSessionToken: readAuthCookie(req, 'loopline_session'),
    });
    setSignedIn(req, res, tokens);
    cookies.clear(res, 'loopline_password_reset');
    await tellOwner();
    res.json(userResponse(user));
  });

  router.post('/password-reset/resend', limitResends, async (req, res) => {
    const token = attemptToken(req, 'loopline_password_reset');
    res.json((await passwordReset.resendPasswordResetCode(token)) satisfies CodeSentResponse);
  });

  router.post('/password', requireUser, limitWrongPasswords, async (req, res) => {
    const sessionToken = readAuthCookie(req, 'loopline_session');
    // Never happens after requireUser. It is here for TypeScript.
    if (sessionToken === undefined) throw new AppError('UNAUTHENTICATED');
    const { user, tellOwner, ...tokens } = await passwordChange.changePassword({
      ...parseBody(changePasswordRequestSchema, req.body),
      userId: currentUser(req).id,
      sessionToken,
    });
    setSignedIn(req, res, tokens);
    await tellOwner();
    res.json(userResponse(user));
  });

  // No requireUser: whoever has no session any more wanted exactly that (D146).
  router.post('/sign-out', async (req, res) => {
    const token = readAuthCookie(req, 'loopline_session');
    if (token !== undefined) await sessions.endSession(token);
    // After saving: without the cookie, nobody could try again to close the session. The device
    // cookie stays, so signing in here needs no code.
    cookies.clear(res, 'loopline_session');
    // An unfinished attempt would show its email to the next person.
    cookies.clear(res, 'loopline_sign_up');
    cookies.clear(res, 'loopline_sign_in');
    cookies.clear(res, 'loopline_password_reset');
    res.json({} satisfies SignOutResponse);
  });

  router.get('/me', requireUser, (req, res) => {
    res.json(userResponse(currentUser(req)));
  });

  return router;
}
