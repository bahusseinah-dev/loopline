import {
  signUpRequestSchema,
  verifyCodeRequestSchema,
  type CodeSentResponse,
  type OpenCodeResponse,
  type UserResponse,
} from '@loopline/shared';
import { Router, type Request } from 'express';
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
import type { SessionService, SignedInUser } from './session-service.ts';
import type { SignUpService } from './sign-up-service.ts';

function signUpToken(req: Request): string {
  const token = readAuthCookie(req, 'loopline_sign_up');
  // The same answer as for an attempt that is over: the app goes back to the form.
  if (token === undefined) throw new AppError('NOT_FOUND');
  return token;
}

function userResponse(user: SignedInUser): UserResponse {
  const { id, name, email, locale, profileCompletedAt } = user;
  return { user: { id, name, email, locale, profileCompleted: profileCompletedAt !== null } };
}

/** Everything under /api/auth. */
export function createAuthRouter(options: {
  signUp: SignUpService;
  sessions: SessionService;
  secureCookies: boolean;
  limits?: Limits;
}): Router {
  const { signUp, sessions, limits = LIMITS } = options;
  const cookies = createAuthCookies({ secure: options.secureCookies });
  const router = Router();

  const limitSignUps = createIpLimit(limits.signUpsPerIp);
  const limitResends = createIpLimit(limits.resendsPerIp);
  const limitFailedChecks = createIpLimit(limits.failedCodeChecksPerIp, {
    onlyErrors: ['CODE_INVALID', 'CODE_EXPIRED'],
  });

  router.post('/sign-up', limitSignUps, async (req, res) => {
    const { token, send } = await signUp.startSignUp(parseBody(signUpRequestSchema, req.body));
    // Before sending: after EMAIL_FAILED the browser needs the cookie to try again.
    cookies.set(res, 'loopline_sign_up', token);
    res.json((await send()) satisfies CodeSentResponse);
  });

  // Lets the code page survive a refresh.
  router.get('/sign-up', async (req, res) => {
    res.json((await signUp.findOpenSignUp(signUpToken(req))) satisfies OpenCodeResponse);
  });

  router.post('/sign-up/verify', limitFailedChecks, async (req, res) => {
    const token = signUpToken(req);
    const { code } = parseBody(verifyCodeRequestSchema, req.body);
    const { user, sessionToken, deviceToken } = await signUp.confirmSignUp({
      token,
      code,
      oldSessionToken: readAuthCookie(req, 'loopline_session'),
    });
    cookies.set(res, 'loopline_session', sessionToken);
    cookies.set(res, 'loopline_device', deviceCookieValue(deviceToken, readDeviceTokens(req)));
    cookies.clear(res, 'loopline_sign_up');
    res.json(userResponse(user));
  });

  router.post('/sign-up/resend', limitResends, async (req, res) => {
    res.json((await signUp.resendSignUpCode(signUpToken(req))) satisfies CodeSentResponse);
  });

  router.get('/me', createRequireUser(sessions), (req, res) => {
    res.json(userResponse(currentUser(req)));
  });

  return router;
}
