import type { ReceivedInvitation } from '@loopline/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useParams } from 'react-router';
import { LoadStatus } from '@/components/load-status.tsx';
import type { User } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { InvitationCard } from './invitation-card.tsx';
import { HomeButton, MessagePage } from './invitation-message.tsx';
import { useReceivedInvitations } from './use-received-invitations.ts';
import { useUserChanged } from './use-user-changed.ts';

/** An invitation from the choice page, for somebody who did not open its link (D34). */
export function InvitationPage() {
  const { invitationId } = useParams();
  const { data: user } = useCurrentUser();
  // RequireUser is around this page, so there always is one.
  if (!user || invitationId === undefined) return null;
  return <WaitingInvitation key={invitationId} id={invitationId} user={user} />;
}

function WaitingInvitation({ id, user }: { id: string; user: User }) {
  const { t } = useTranslation('companies');
  const { data, error, isFetching, refetch } = useReceivedInvitations(user.id);
  const userChanged = useUserChanged();
  // Remembered: a newer list, from after the answer, does not have it any more.
  const [shown, setShown] = useState<ReceivedInvitation>();
  const found = data?.invitations.find((one) => one.id === id);
  if (found && !shown) setShown(found);

  if (userChanged) {
    return (
      <MessagePage
        title={t('invitation.mismatch.title')}
        tabTitle={t('invitation.mismatch.title')}
        text={t('errors.userChangedInInvitation', { name: user.name })}
      >
        <HomeButton />
      </MessagePage>
    );
  }
  const invitation = shown ?? found;
  if (invitation) return <InvitationCard invitation={invitation} user={user} />;
  if (isFetching || error) {
    return <LoadStatus error={isFetching ? null : error} onRetry={() => void refetch()} />;
  }
  // Answered, cancelled or expired. That page shows what is still waiting.
  return <Navigate to="/start" replace />;
}
