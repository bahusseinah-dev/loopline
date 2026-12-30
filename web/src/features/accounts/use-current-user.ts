import { userResponseSchema } from '@loopline/shared';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';
import type { User } from './first-page.ts';
import {
  CURRENT_USER_KEY,
  endSession,
  forgetPreviousUser,
  isUnauthenticated,
  replaceUser,
  signedInUser,
} from './session.ts';

async function fetchCurrentUser(client: QueryClient, signal: AbortSignal): Promise<User | null> {
  try {
    const { user } = await apiRequest(userResponseSchema, '/api/auth/me', { signal });
    // Cancelled meanwhile, because somebody signed in here: this answer is about the past.
    signal.throwIfAborted();
    forgetPreviousUser(client, user);
    return user;
  } catch (error) {
    // Not a failure: it is the answer for a visitor. For somebody who was signed in it stays an
    // error, and the query client ends the session as after any other request.
    if (isUnauthenticated(error) && !signedInUser(client)) return null;
    throw error;
  }
}

/** `data` is the signed-in user, null for a visitor, and undefined while we do not know. */
export function useCurrentUser() {
  return useQuery({
    queryKey: CURRENT_USER_KEY,
    queryFn: ({ client, signal }) => fetchCurrentUser(client, signal),
    retry: false,
    networkMode: 'always',
    // Never forgotten while the app is open: a later answer is compared with it.
    gcTime: Infinity,
  });
}

/** Call it after signing in. Every page that asks who the user is then draws itself again. */
export async function saveCurrentUser(queryClient: QueryClient, user: User): Promise<void> {
  // A "who am I?" that was sent before would answer "nobody" and overwrite the user.
  await queryClient.cancelQueries({ queryKey: CURRENT_USER_KEY });
  forgetPreviousUser(queryClient, user);
  queryClient.setQueryData(CURRENT_USER_KEY, user);
}

/** Call it after the user changed their own data, so the top bar shows it at once. */
export async function updateCurrentUser(queryClient: QueryClient, user: User): Promise<void> {
  // Somebody else can be signed in by now, or nobody. A late answer must not bring the user back.
  if (signedInUser(queryClient)?.id !== user.id) return;
  // A "who am I?" that was sent before would answer with the old data.
  await queryClient.cancelQueries({ queryKey: CURRENT_USER_KEY });
  if (signedInUser(queryClient)?.id !== user.id) return;
  queryClient.setQueryData(CURRENT_USER_KEY, user);
}

/** Call it after USER_CHANGED: asks who is signed in now, and opens the page again for them. */
export async function loadChangedUser(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries({ queryKey: CURRENT_USER_KEY });
  try {
    const { user } = await apiRequest(userResponseSchema, '/api/auth/me');
    replaceUser(queryClient, user);
  } catch (error) {
    if (isUnauthenticated(error)) endSession(queryClient);
    // Any other error: the form stays open with an error, and sending it again is still safe.
  }
}
