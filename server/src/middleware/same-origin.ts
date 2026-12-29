import type { Request, RequestHandler } from 'express';
import { AppError } from '../errors.ts';

const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function comesFromOurSite(req: Request): boolean {
  // The browser writes both headers itself; the code of a page cannot change them.
  const fetchSite = req.get('Sec-Fetch-Site');
  if (fetchSite !== undefined) return fetchSite === 'same-origin';

  // Older browsers. Host is the address that the browser itself used, so the two are the same
  // for a page of ours. That only holds while every proxy in front of us passes Host on.
  const origin = req.get('Origin');
  if (origin !== undefined) {
    return URL.canParse(origin) && new URL(origin).host === req.get('Host');
  }

  // Not a modern browser but a tool such as curl, which carries nobody's cookies by accident.
  return true;
}

/**
 * Stops CSRF: another site makes the visitor's browser send us a request, and the browser adds
 * the visitor's cookies to it (D140). Reading is allowed, so a GET must never change data.
 */
export const requireSameOrigin: RequestHandler = (req, _res, next) => {
  if (!READ_ONLY_METHODS.has(req.method) && !comesFromOurSite(req)) {
    throw new AppError('FORBIDDEN');
  }
  next();
};
