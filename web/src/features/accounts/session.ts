import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api.ts';
import type { User } from './first-page.ts';
import type { ReturnTo } from './form-state.ts';

export const CURRENT_USER_KEY = ['current-user'];

/** While it runs, "nobody is signed in" is what the user wants, and not news. */
export const SIGN_OUT_KEY = ['sign-out'];

// Only in memory, and not in the router's state: that would bring the message back after a refresh.
// It holds the id of the user whose session it was.
const SESSION_ENDED_KEY = ['session-ended'];

/** Somebody was signed in since this page was loaded, and is not any more. */
export const HAD_USER_KEY = ['had-user'];

// As the one above: only in memory.
const USER_CHANGED_KEY = ['user-changed'];

/** Checks our code and not the HTTP status: a wrong password is a 401 too. */
export function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'UNAUTHENTICATED';
}

/** Undefined for a visitor, and while we do not know. */
export function signedInUser(queryClient: QueryClient): User | undefined {
  return queryClient.getQueryData<User | null>(CURRENT_USER_KEY) ?? undefined;
}

/** Everything that was loaded for the user. Requests that still run are forgotten too. */
function forgetLoadedData(queryClient: QueryClient): void {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== CURRENT_USER_KEY[0] });
  queryClient.getMutationCache().clear();
}

/** Call it before `next` becomes the current user. Nobody may see the data of somebody else. */
export function forgetPreviousUser(queryClient: QueryClient, next: User): void {
  const previous = signedInUser(queryClient);
  if (previous && previous.id !== next.id) forgetLoadedData(queryClient);
}

/**
 * The server does not know our session any more. Does nothing for a visitor, whose session cannot
 * end. So of several answers at the same moment only the first one counts.
 */
export function endSession(queryClient: QueryClient): void {
  const user = signedInUser(queryClient);
  if (!user) return;
  const isSigningOut = queryClient.isMutating({ mutationKey: SIGN_OUT_KEY }) > 0;
  forgetLoadedData(queryClient);
  if (!isSigningOut) queryClient.setQueryData(SESSION_ENDED_KEY, user.id);
  queryClient.setQueryData(HAD_USER_KEY, true);
  // RequireUser sees this and opens the sign-in page.
  queryClient.setQueryData(CURRENT_USER_KEY, null);
}

/**
 * This user signed out, here or in another tab. As `endSession`, but without the message. Does
 * nothing when the app already belongs to somebody else.
 */
export async function leaveSession(queryClient: QueryClient, userId: string): Promise<void> {
  if (signedInUser(queryClient)?.id !== userId) return;
  // A "who am I?" that was sent before would answer with the user again.
  await queryClient.cancelQueries({ queryKey: CURRENT_USER_KEY });
  if (signedInUser(queryClient)?.id !== userId) return;
  forgetLoadedData(queryClient);
  queryClient.setQueryData(HAD_USER_KEY, true);
  queryClient.setQueryData(CURRENT_USER_KEY, null);
}

/**
 * What the sign-in page has to know about the address that somebody could not open. Undefined
 * after signing out: the next person must not land on the page of the one before, also not when
 * they press Back.
 */
export function returnToOf(queryClient: QueryClient, path: string): ReturnTo | undefined {
  const userId = queryClient.getQueryData<string>(SESSION_ENDED_KEY);
  if (userId !== undefined) return { path, userId };
  return queryClient.getQueryData(HAD_USER_KEY) === true ? undefined : { path };
}

/**
 * A form was refused because `next` is signed in now (D147). Their page opens instead, and says
 * why. Without the message when the app had already noticed the change by itself.
 */
export function replaceUser(queryClient: QueryClient, next: User): void {
  const isOther = signedInUser(queryClient)?.id !== next.id;
  forgetPreviousUser(queryClient, next);
  if (isOther) queryClient.setQueryData(USER_CHANGED_KEY, true);
  // RequireUser sees this and builds the page again.
  queryClient.setQueryData(CURRENT_USER_KEY, next);
}

export function hasUserChanged(queryClient: QueryClient): boolean {
  return queryClient.getQueryData(USER_CHANGED_KEY) === true;
}

/** Call it when the message is on the screen, so it does not come back later. */
export function forgetUserChanged(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: USER_CHANGED_KEY });
}

export function hasSessionEnded(queryClient: QueryClient): boolean {
  return queryClient.getQueryData(SESSION_ENDED_KEY) !== undefined;
}

/** Call it when the message is on the screen, so it does not come back later. */
export function forgetSessionEnded(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: SESSION_ENDED_KEY });
}
