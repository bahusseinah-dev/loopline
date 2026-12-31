import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { LoadStatus } from '@/components/load-status.tsx';
import type { User } from '@/features/accounts/first-page.ts';
import type { FormState } from '@/features/accounts/form-state.ts';
import {
  forgetInvitation,
  keepInvitation,
  readInvitation,
} from '@/features/accounts/kept-invitation.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { ApiError } from '@/lib/api.ts';
import { InvitationCard } from './invitation-card.tsx';
import { MismatchPage, OutcomePage } from './invitation-message.tsx';
import { outcomeOf, readOutcome, type Outcome } from './invitation-outcome.ts';
import { useOpenedInvitation } from './use-received-invitations.ts';
import { useUserChanged } from './use-user-changed.ts';

/** The address in the invitation's email, `/invitations#<token>`. Also for a visitor (UC09). */
export function InvitationLinkPage() {
  const location = useLocation();
  const { data: user, error, refetch } = useCurrentUser();

  const token = location.hash.slice(1);
  if (token !== '') return <KeepToken token={token} />;
  if (user === undefined) return <LoadStatus error={error} onRetry={() => void refetch()} />;

  // Built again for every opened link, and for another person.
  const key = `${location.key} ${user?.id ?? ''}`;
  const outcome = readOutcome(location.state);
  if (outcome) return <OutcomePage key={key} outcome={outcome} user={user} />;
  return <KeptLink key={key} user={user} />;
}

/** Takes the token out of the address before anything else happens. */
function KeepToken({ token }: { token: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    keepInvitation({ token });
    void navigate('/invitations', { replace: true });
  }, [navigate, token]);
  return <LoadStatus error={null} onRetry={() => undefined} />;
}

function KeptLink({ user }: { user: User | null }) {
  const [token] = useState(() => readInvitation()?.token);
  // Somebody typed the address, or came back to an invitation that is over.
  if (token === undefined) return <OutcomePage outcome={{ kind: 'oldLink' }} user={user} />;
  return <OpenedLink token={token} user={user} />;
}

function OpenedLink({ token, user }: { token: string; user: User | null }) {
  const { t } = useTranslation('companies');
  const { data, error, isFetching, refetch } = useOpenedInvitation(token, user?.id ?? null);
  const userChanged = useUserChanged();
  const notice =
    userChanged && user ? (
      <ErrorBox>{t('errors.userChangedInInvitation', { name: user.name })}</ErrorBox>
    ) : undefined;

  if (isFetching) return <LoadStatus error={null} onRetry={() => undefined} />;

  const outcome = outcomeOf(error, user?.id);
  if (outcome) return <EndLink outcome={outcome} />;

  const invitedEmail =
    error instanceof ApiError && error.code === 'INVITATION_EMAIL_MISMATCH'
      ? error.invitedEmail
      : undefined;
  // These answers name what the server knows about the session.
  const answeredForUser = data?.status === 'ready' || invitedEmail !== undefined;
  const answeredForVisitor = data?.status === 'sign_in_first';
  if (user ? answeredForVisitor : answeredForUser) {
    return <AskWhoAgain userId={user?.id} onSame={() => void refetch()} />;
  }

  if (data?.status === 'sign_in_first') {
    const state: FormState = { email: data.email, invited: true };
    return <Navigate to={data.hasAccount ? '/sign-in' : '/sign-up'} replace state={state} />;
  }
  if (user && data) {
    return <InvitationCard invitation={data.invitation} user={user} notice={notice} />;
  }
  if (user && invitedEmail !== undefined) {
    return <MismatchPage user={user} invitedEmail={invitedEmail} notice={notice} />;
  }
  return <LoadStatus error={error} onRetry={() => void refetch()} />;
}

/** The link is dead, so nothing may use it again: not a reload, and not Back. */
function EndLink({ outcome }: { outcome: Outcome }) {
  const navigate = useNavigate();
  const [state] = useState({ outcome });
  useEffect(() => {
    forgetInvitation();
    void navigate('/invitations', { replace: true, state });
  }, [navigate, state]);
  return <LoadStatus error={null} onRetry={() => undefined} />;
}

/** The session ended, or somebody signed in from another tab, and this tab did not notice yet. */
function AskWhoAgain({ userId, onSame }: { userId: string | undefined; onSame: () => void }) {
  const { error, refetch } = useCurrentUser();
  const [ask] = useState(() => async () => {
    const answer = await refetch();
    // For another person the whole page is built again. Otherwise only the link's answer was old.
    if (answer.isSuccess && answer.data?.id === userId) onSame();
  });
  useEffect(() => {
    void ask();
  }, [ask]);
  return <LoadStatus error={error} onRetry={() => void ask()} />;
}
