import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { AccountMenu } from '@/features/accounts/account-menu.tsx';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { useSignOut } from '@/features/accounts/use-sign-out.ts';
import { ErrorBox } from './error-box.tsx';
import { TopBar } from './top-bar.tsx';

export function AppLayout() {
  const { t } = useTranslation('accounts');
  const { data: user } = useCurrentUser();
  const signOut = useSignOut();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b">
        <TopBar className="mx-auto max-w-5xl px-4">
          {/* A visitor can see the not-found page, and has no account to show. */}
          {user && <AccountMenu user={user} signOut={signOut} />}
        </TopBar>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        {user && signOut.isError && (
          <div className="mb-6">
            <ErrorBox>{t('errors.signOutFailed')}</ErrorBox>
          </div>
        )}
        {/* React Router puts the current page here. */}
        <Outlet />
      </main>
    </div>
  );
}
