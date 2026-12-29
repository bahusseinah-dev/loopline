import type { CookieOptions, Request, Response } from 'express';
import { SESSION_VALID_MS } from './session-service.ts';
import { ATTEMPT_VALID_MS } from './sign-up-service.ts';

const YEAR_MS = 365 * 24 * 60 * 60_000;

// How long the browser keeps each cookie. The server checks the session and the attempt itself.
const MAX_AGE_MS = {
  loopline_session: SESSION_VALID_MS,
  loopline_device: YEAR_MS,
  loopline_sign_up: ATTEMPT_VALID_MS,
};

export type AuthCookie = keyof typeof MAX_AGE_MS;

export type AuthCookies = {
  set: (res: Response, name: AuthCookie, token: string) => void;
  clear: (res: Response, name: AuthCookie) => void;
};

/** `secure` sends the cookies over HTTPS only. Off in development, which has no HTTPS. */
export function createAuthCookies({ secure }: { secure: boolean }): AuthCookies {
  // httpOnly hides the cookie from JavaScript, so a script injected into a page cannot steal it.
  // A browser only removes a cookie when these are the same as when it was set.
  const options: CookieOptions = { httpOnly: true, sameSite: 'lax', secure, path: '/' };

  return {
    set: (res, name, token) => {
      res.cookie(name, token, { ...options, maxAge: MAX_AGE_MS[name] });
    },
    clear: (res, name) => {
      res.clearCookie(name, options);
    },
  };
}

export function readAuthCookie(req: Request, name: AuthCookie): string | undefined {
  const value = (req.cookies as Record<string, unknown>)[name];
  // cookie-parser turns a value that starts with 'j:' into an object. Ours are always text.
  return typeof value === 'string' ? value : undefined;
}
