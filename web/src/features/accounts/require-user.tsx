import { Navigate, Outlet } from 'react-router';
import { LoadStatus } from '@/components/load-status.tsx';
import { useCurrentUser } from './use-current-user.ts';

/**
 * Around every page that needs a signed-in user. It only decides what is shown: the data itself
 * is protected by the server.
 */
export function RequireUser() {
  const { data: user, error, refetch } = useCurrentUser();

  // The user first: a lost connection later is an error too, but it signs nobody out.
  // With the key, React builds the page again for another user, and keeps nothing of the first.
  if (user) return <Outlet key={user.id} />;
  if (user === null) return <Navigate to="/sign-in" replace />;
  return <LoadStatus error={error} onRetry={() => void refetch()} />;
}
