import { useTranslation } from 'react-i18next';
import { Navigate, Outlet } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { Button } from '@/components/ui/button.tsx';
import { errorText } from '@/lib/error-text.ts';
import { useCurrentUser } from './use-current-user.ts';

/**
 * Around every page that needs a signed-in user. It only decides what is shown: the data itself
 * is protected by the server.
 */
export function RequireUser() {
  const { t } = useTranslation(['accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const { data: user, error, refetch } = useCurrentUser();

  // The user first: a lost connection later is an error too, but it signs nobody out.
  // With the key, React builds the page again for another user, and keeps nothing of the first.
  if (user) return <Outlet key={user.id} />;
  if (user === null) return <Navigate to="/sign-in" replace />;

  return (
    <>
      <title>{t('appName', { ns: 'common' })}</title>
      {error ? (
        <div className="flex max-w-108 flex-col items-start gap-4">
          <ErrorBox>{errorText(tCommon, error)}</ErrorBox>
          <Button variant="outline" onClick={() => void refetch()}>
            {t('code.tryAgain')}
          </Button>
        </div>
      ) : (
        <p role="status" className="text-muted-foreground">
          {t('code.loading')}
        </p>
      )}
    </>
  );
}
