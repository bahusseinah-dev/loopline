import { useQueryClient } from '@tanstack/react-query';
import { createPath, Navigate, Outlet, useLocation } from 'react-router';
import { LoadStatus } from '@/components/load-status.tsx';
import type { FormState } from './form-state.ts';
import { returnToOf } from './session.ts';
import { useCurrentUser } from './use-current-user.ts';

/**
 * Around every page that needs a signed-in user. It only decides what is shown: the data itself
 * is protected by the server.
 */
export function RequireUser() {
  const { data: user, error, refetch } = useCurrentUser();
  const queryClient = useQueryClient();
  const location = useLocation();

  // The user first: a lost connection later is an error too, but it signs nobody out.
  // With the key, React builds the page again for another user, and keeps nothing of the first.
  if (user) return <Outlet key={user.id} />;
  if (user === null) {
    // In the router's state and never in the address: nobody can make a link that leads elsewhere.
    const returnTo = returnToOf(queryClient, createPath(location));
    const state = returnTo ? ({ returnTo } satisfies FormState) : null;
    return <Navigate to="/sign-in" replace state={state} />;
  }
  return <LoadStatus error={error} onRetry={() => void refetch()} />;
}
