import { USER_ID_HEADER } from '@loopline/shared';
import type { Request, RequestHandler } from 'express';
import { AppError } from '../../errors.ts';
import { readAuthCookie } from './auth-cookies.ts';
import type { SessionService, SignedInUser } from './session-service.ts';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by `requireUser`. Read it with `currentUser(req)`. */
    user?: SignedInUser;
  }
}

/**
 * Put it before every route that needs a signed-in user. Answers UNAUTHENTICATED without one.
 *
 * All tabs of a browser share one session, so somebody else can sign in while a form is open. The
 * page says in a header whom it was opened for, and for another person the answer is USER_CHANGED:
 * the form must not be saved on their account (D147). Only the session decides who the user is.
 * The header proves nothing, and a request without it is accepted.
 */
export function createRequireUser(sessions: SessionService): RequestHandler {
  return async (req, _res, next) => {
    const token = readAuthCookie(req, 'loopline_session');
    if (token === undefined) throw new AppError('UNAUTHENTICATED');
    const user = await sessions.requireSessionUser(token);
    const openedFor = req.get(USER_ID_HEADER);
    if (openedFor !== undefined && openedFor !== user.id) throw new AppError('USER_CHANGED');
    req.user = user;
    next();
  };
}

/**
 * For a route that also answers somebody who is not signed in: undefined then, also when the
 * session is over. Only for reading. It does not look at the header above.
 */
export function createFindUser(
  sessions: SessionService,
): (req: Request) => Promise<SignedInUser | undefined> {
  return async (req) => {
    const token = readAuthCookie(req, 'loopline_session');
    if (token === undefined) return undefined;
    try {
      return await sessions.requireSessionUser(token);
    } catch (error) {
      if (error instanceof AppError && error.code === 'UNAUTHENTICATED') return undefined;
      throw error;
    }
  };
}

export function currentUser(req: Request): SignedInUser {
  if (req.user === undefined) throw new Error('this route needs the requireUser middleware');
  return req.user;
}
