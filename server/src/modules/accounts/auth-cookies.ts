import type { CookieOptions, Request, Response } from 'express';
import { PASSWORD_RESET_VALID_MS } from './password-reset-service.ts';
import { DEVICE_VALID_MS, SESSION_VALID_MS } from './session-service.ts';
import { SIGN_IN_ATTEMPT_VALID_MS } from './sign-in-service.ts';
import { ATTEMPT_VALID_MS } from './sign-up-service.ts';

// How long the browser keeps each cookie. The server checks how old they are itself.
const MAX_AGE_MS = {
  loopline_session: SESSION_VALID_MS,
  loopline_device: DEVICE_VALID_MS,
  loopline_sign_up: ATTEMPT_VALID_MS,
  loopline_sign_in: SIGN_IN_ATTEMPT_VALID_MS,
  loopline_password_reset: PASSWORD_RESET_VALID_MS,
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

/** The most people that one browser is remembered for. */
const MAX_DEVICE_TOKENS = 5;
const DEVICE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The device cookie holds one token for each person who confirmed this browser, the last one
 * first, with dots between them (D144). With a single token, two people who share a browser would
 * make each other's device new again at every sign-in.
 */
export function readDeviceTokens(req: Request): string[] {
  const tokens = readAuthCookie(req, 'loopline_device')?.split('.') ?? [];
  return tokens.filter((token) => DEVICE_TOKEN.test(token)).slice(0, MAX_DEVICE_TOKENS);
}

/** The new value of the cookie: `token` first, and the oldest one drops out when it is full. */
export function deviceCookieValue(token: string, known: readonly string[]): string {
  return [token, ...known.filter((one) => one !== token)].slice(0, MAX_DEVICE_TOKENS).join('.');
}
