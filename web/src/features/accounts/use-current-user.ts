import { userResponseSchema } from '@loopline/shared';
import { useQuery } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api.ts';
import type { User } from './first-page.ts';

export const CURRENT_USER_KEY = ['current-user'];

async function fetchCurrentUser(signal: AbortSignal): Promise<User | null> {
  try {
    return (await apiRequest(userResponseSchema, '/api/auth/me', { signal })).user;
  } catch (error) {
    // Not a failure: it is the answer for a visitor.
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return null;
    throw error;
  }
}

/** `data` is the signed-in user, null for a visitor, and undefined while we do not know. */
export function useCurrentUser() {
  return useQuery({
    queryKey: CURRENT_USER_KEY,
    queryFn: ({ signal }) => fetchCurrentUser(signal),
    retry: false,
    networkMode: 'always',
  });
}
