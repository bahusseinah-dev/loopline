import type { UserResponse } from '@loopline/shared';

export type User = UserResponse['user'];

/** Every page inside a company has the company in its address, so a link can name it (D150). */
export function companyPath(companyId: string, page: '' | '/profile' = ''): string {
  return `/companies/${companyId}${page}`;
}

/**
 * The only place that decides which page opens after somebody signed in, or opens the site (D133).
 * The first step that is missing, or else the company.
 */
export function firstPageFor(user: User): string {
  if (user.companyId === null) return '/start';
  if (!user.profileCompleted) return '/profile';
  return companyPath(user.companyId);
}
