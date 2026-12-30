import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { AccountMenu } from '@/features/accounts/account-menu.tsx';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { useSignOut } from '@/features/accounts/use-sign-out.ts';
import { cn } from '@/lib/utils.ts';
import { ErrorBox } from './error-box.tsx';
import { SkipLink } from './skip-link.tsx';
import { TopBar } from './top-bar.tsx';

/** The frame after sign-in: the top bar, the page, and beside them the sidebar of a company. */
export function AppFrame(props: {
  /** Where "Profile" in the account menu leads. */
  profilePath: string;
  sidebar?: ReactNode;
  /** In the top bar, in the place of the logo. */
  topBarStart?: ReactNode;
}) {
  const { t } = useTranslation('accounts');
  const { data: user } = useCurrentUser();
  const signOut = useSignOut();

  return (
    <div className="flex min-h-dvh">
      <SkipLink />
      {/* First in the row: on the right side on an Arabic page. */}
      {props.sidebar}
      {/* min-w-0: a long word may not make this part wider than the screen. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-b">
          <TopBar className="px-4 sm:px-8" start={props.topBarStart}>
            {/* A visitor can see the not-found page, and has no account to show. */}
            {user && <AccountMenu user={user} signOut={signOut} profilePath={props.profilePath} />}
          </TopBar>
        </header>

        <main
          id="main"
          tabIndex={-1}
          className={cn(
            'mx-auto w-full max-w-5xl flex-1 px-4',
            props.sidebar === undefined ? 'py-8' : 'py-6',
          )}
        >
          {user && signOut.isError && (
            <div className="mb-6">
              <ErrorBox>{t('errors.signOutFailed')}</ErrorBox>
            </div>
          )}
          {/* React Router puts the current page here. */}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/** For the pages outside a company. */
export function AppLayout() {
  return <AppFrame profilePath="/profile" />;
}
