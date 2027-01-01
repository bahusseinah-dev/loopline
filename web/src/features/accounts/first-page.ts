import type { UserResponse } from '@loopline/shared';
import type { ReturnTo } from './form-state.ts';

export type User = UserResponse['user'];

type CompanyPage = '' | '/profile' | '/members' | '/members/invitations' | '/members/invite';

/** Every page inside a company has the company in its address, so a link can name it (D150). */
export function companyPath(companyId: string, page: CompanyPage = ''): string {
  return `/companies/${companyId}${page}`;
}

// Only to read an address with the browser's own rules. Nothing is ever sent there.
const APP_ORIGIN = 'https://app.invalid';

/**
 * The address, if it is a page inside the app that somebody can return to. The browser reads it
 * and not a pattern of ours: for a browser, `/\example.com` is another site too.
 */
function pageInsideApp(path: string): string | undefined {
  if (!path.startsWith('/') || !URL.canParse(path, APP_ORIGIN)) return undefined;
  const { origin, pathname, search, hash } = new URL(path, APP_ORIGIN);
  if (origin !== APP_ORIGIN || pathname.startsWith('//')) return undefined;
  // The pages for a visitor would only send a signed-in user on.
  if (/^\/(sign-in|sign-up|password-reset)(\/|$)/i.test(pathname)) return undefined;
  // `/` is no page: it asks this file again.
  return pathname === '/' ? undefined : `${pathname}${search}${hash}`;
}

/**
 * The only place that decides which page opens after somebody signed in, or opens the site (D133).
 * The first step that is missing, then the page they came from, or else the company.
 */
export function firstPageFor(user: User, returnTo?: ReturnTo): string {
  if (user.companyId === null) return '/start';
  if (!user.profileCompleted) return '/profile';
  // The page of somebody else is not for this user.
  const isTheirs = returnTo?.userId === undefined || returnTo.userId === user.id;
  const page = returnTo && isTheirs ? pageInsideApp(returnTo.path) : undefined;
  return page ?? companyPath(user.companyId);
}
