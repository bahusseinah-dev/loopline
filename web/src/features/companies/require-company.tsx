import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, useNavigate } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { LoadStatus } from '@/components/load-status.tsx';
import { Button } from '@/components/ui/button.tsx';
import type { User } from '@/features/accounts/first-page.ts';
import { forgetUserChanged, hasUserChanged } from '@/features/accounts/session.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { errorText } from '@/lib/error-text.ts';
import { useCompany, useCompanyId } from './use-company.ts';

/**
 * Around every page inside a company, and inside RequireUser. It only decides what is shown: the
 * server checks the membership at every request.
 */
export function RequireCompany() {
  const companyId = useCompanyId();
  const { data: user } = useCurrentUser();
  const profileCompleted = user?.profileCompleted === true;
  const { data: company, error, refetch } = useCompany(companyId, { enabled: profileCompleted });

  if (!user) return null;
  // The step before the company's pages (D133).
  if (!profileCompleted) return <Navigate to="/profile" replace />;
  // With the key, React builds the page again for another company, and a form never moves along.
  if (company) return <Outlet key={companyId} />;
  if (company === null) return <NotAMember user={user} />;
  return <LoadStatus error={error} onRetry={() => void refetch()} />;
}

/** The same for a wrong link and for an ended membership: the server does not tell them apart. */
function NotAMember({ user }: { user: User }) {
  const { t } = useTranslation(['companies', 'common']);
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { refetch } = useCurrentUser();
  const [error, setError] = useState<Error | null>(null);
  // A form in the company was refused, because this user signed in from another tab (D147).
  const [userChanged] = useState(() => hasUserChanged(queryClient));
  useEffect(() => {
    forgetUserChanged(queryClient);
  }, [queryClient]);

  async function goHome() {
    // Asks first: the company that we remember for this user can be the one that is over.
    const answer = await refetch();
    setError(answer.error);
    if (answer.isSuccess) await navigate('/');
  }

  return (
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${t('notAMember.title')} · ${t('appName', { ns: 'common' })}`}</title>
      {userChanged && (
        <div className="mb-5.5">
          <ErrorBox>{t('errors.userChangedInCompany', { name: user.name })}</ErrorBox>
        </div>
      )}
      <h1 className="text-[28px] leading-9 font-semibold">{t('notAMember.title')}</h1>
      <p className="text-muted-foreground mt-1.5 leading-6.5">{t('notAMember.text')}</p>
      <div className="mt-5.5 flex flex-col items-start gap-4">
        {error && <ErrorBox>{errorText(tCommon, error)}</ErrorBox>}
        <Button size="lg" onClick={() => void goHome()}>
          {t('notAMember.goHome')}
        </Button>
      </div>
    </div>
  );
}
