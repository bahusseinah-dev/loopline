import { Navigate } from 'react-router';
import { firstPageFor } from './first-page.ts';
import { useCurrentUser } from './use-current-user.ts';

/** The address `/` has no page of its own. A session lasts 30 days, so most visits start here. */
export function FirstPageRedirect() {
  const { data: user } = useCurrentUser();
  // RequireUser is around this page, so there always is one.
  return user ? <Navigate to={firstPageFor(user)} replace /> : null;
}
