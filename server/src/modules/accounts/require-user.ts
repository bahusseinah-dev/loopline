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

/** Put it before every route that needs a signed-in user. Answers UNAUTHENTICATED without one. */
export function createRequireUser(sessions: SessionService): RequestHandler {
  return async (req, _res, next) => {
    const token = readAuthCookie(req, 'loopline_session');
    if (token === undefined) throw new AppError('UNAUTHENTICATED');
    req.user = await sessions.requireSessionUser(token);
    next();
  };
}

export function currentUser(req: Request): SignedInUser {
  if (req.user === undefined) throw new Error('this route needs the requireUser middleware');
  return req.user;
}
