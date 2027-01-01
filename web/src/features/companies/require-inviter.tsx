import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { HomeButton, MessagePage } from './invitation-message.tsx';
import { useCompany, useCompanyId } from './use-company.ts';
import { useUserChanged } from './use-user-changed.ts';

/**
 * Around the pages for inviting, and inside RequireCompany. It only decides what is shown: the
 * server checks the permission at every request. After a refusal the company is loaded again, so
 * this page also opens when the permission is taken away.
 */
export function RequireInviter() {
  const { data: company } = useCompany(useCompanyId(), { enabled: true });
  if (!company) return null;
  return company.canInvite ? <Outlet /> : <CannotInvite />;
}

function CannotInvite() {
  const { t } = useTranslation('companies');
  const text = useUserChangedText();
  return (
    <MessagePage
      title={t('cannotInvite.title')}
      tabTitle={t('cannotInvite.title')}
      text={t('cannotInvite.text')}
      notice={text && <ErrorBox>{text}</ErrorBox>}
    >
      <HomeButton />
    </MessagePage>
  );
}

/** Why the page opened again, for somebody who signed in from another tab (D147). */
function useUserChangedText(): string | undefined {
  const { t } = useTranslation('companies');
  const { data: user } = useCurrentUser();
  const userChanged = useUserChanged();
  return userChanged && user ? t('errors.userChangedInCompany', { name: user.name }) : undefined;
}

/** Above the title. Once a page has hidden it, it does not come back. */
export function UserChangedNotice() {
  const text = useUserChangedText();
  if (text === undefined) return null;
  return (
    <div className="mb-5.5">
      <ErrorBox>{text}</ErrorBox>
    </div>
  );
}
