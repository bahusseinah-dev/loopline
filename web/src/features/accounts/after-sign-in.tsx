import { Navigate } from 'react-router';
import { firstPageFor, type User } from './first-page.ts';
import type { FormState } from './form-state.ts';
import { readInvitation } from './kept-invitation.ts';

/** The way out of every page for a visitor, when somebody is signed in. */
export function AfterSignIn({ user, entered }: { user: User; entered: FormState }) {
  // Before every other step: whoever came from an invitation wants to answer it (UC09).
  const hasInvitation = entered.invited === true && readInvitation() !== undefined;
  return (
    <Navigate
      to={hasInvitation ? '/invitations' : firstPageFor(user, entered.returnTo)}
      // In the place of this page in the history, so Back does not return here.
      replace
    />
  );
}
