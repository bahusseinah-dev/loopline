import type { UserResponse } from '@loopline/shared';

export type User = UserResponse['user'];

/**
 * The only place that decides which page opens after somebody signed in (D133). Until the choice
 * and welcome pages exist (task 20), everybody goes to the home page.
 */
// The pages already pass the user, so only this function changes later.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function firstPageFor(_user: User): string {
  return '/';
}
