import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { Button } from '@/components/ui/button.tsx';
import { companyPath, type User } from '@/features/accounts/first-page.ts';
import { forgetInvitation } from '@/features/accounts/kept-invitation.ts';
import { useSignOut } from '@/features/accounts/use-sign-out.ts';
import { errorText } from '@/lib/error-text.ts';
import { companyInfoKey } from './company-data.ts';
import type { Outcome } from './invitation-outcome.ts';
import { useGoHome } from './use-go-home.ts';

/** A page with a title, one text and its buttons. */
export function MessagePage(props: {
  title: ReactNode;
  /** For the browser's tab. */
  tabTitle: string;
  text: ReactNode;
  /** Above the title. */
  notice?: ReactNode;
  children: ReactNode;
}) {
  const { title, tabTitle, text, notice, children } = props;
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  // It often takes the place of another page without a click on a link. The focus tells a screen
  // reader, and the keyboard goes on from here.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${tabTitle} · ${t('appName')}`}</title>
      {notice !== undefined && <div className="mb-5.5">{notice}</div>}
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-[28px] leading-9 font-semibold wrap-anywhere outline-none"
      >
        {title}
      </h1>
      <p className="mt-5 leading-6.5 wrap-anywhere">{text}</p>
      <div className="mt-5.5 flex flex-col items-start gap-4">{children}</div>
    </div>
  );
}

export function HomeButton() {
  const { t } = useTranslation('companies');
  const { t: tCommon } = useTranslation();
  const { goHome, error } = useGoHome();
  return (
    <>
      {error && <ErrorBox>{errorText(tCommon, error)}</ErrorBox>}
      <Button size="lg" onClick={() => void goHome({ replace: true })}>
        {t('notAMember.goHome')}
      </Button>
    </>
  );
}

/** The invitation is over for this person. `user` is null for a visitor. */
export function OutcomePage({ outcome, user }: { outcome: Outcome; user: User | null }) {
  const { t } = useTranslation(['companies', 'accounts']);
  const queryClient = useQueryClient();

  if (outcome.kind === 'declined' || outcome.kind === 'already') {
    // Somebody else came back to this page. It would tell them who works where.
    if (outcome.userId !== user?.id) return <Navigate to="/" replace />;
  }

  if (outcome.kind === 'already') {
    const { company } = outcome;
    return (
      <MessagePage
        title={
          <Trans
            t={t}
            i18nKey="invitation.already.title"
            components={{ company: <bdi>{company.name}</bdi> }}
          />
        }
        tabTitle={company.name}
        text={t('invitation.already.text')}
      >
        <Button size="lg" asChild>
          <Link
            to={companyPath(company.id)}
            replace
            onClick={() => {
              // It can still say "not a member", for somebody who opened its address before.
              queryClient.removeQueries({ queryKey: companyInfoKey(company.id) });
            }}
          >
            {t('invitation.already.open')}
          </Link>
        </Button>
      </MessagePage>
    );
  }

  const { kind } = outcome;
  return (
    <MessagePage
      title={t(`invitation.${kind}.title`)}
      tabTitle={t(`invitation.${kind}.title`)}
      text={
        kind === 'declined' ? (
          <Trans
            t={t}
            i18nKey="invitation.declined.text"
            components={{ company: <bdi className="font-semibold">{outcome.companyName}</bdi> }}
          />
        ) : (
          t(`invitation.${kind}.text`)
        )
      }
    >
      {user ? (
        <HomeButton />
      ) : (
        // A visitor has no home page.
        <Button size="lg" asChild>
          <Link to="/sign-in">{t('signIn.title', { ns: 'accounts' })}</Link>
        </Button>
      )}
    </MessagePage>
  );
}

const email = (address: string) => <bdi dir="ltr">{address}</bdi>;

/** The link works, but for another email (D38). It is kept, because one step makes it usable. */
export function MismatchPage(props: { user: User; invitedEmail: string; notice?: ReactNode }) {
  const { user, invitedEmail, notice } = props;
  const { t } = useTranslation(['companies', 'accounts']);
  const { t: tCommon } = useTranslation();
  const signOut = useSignOut({ toAnswerInvitation: true });
  const { goHome, error } = useGoHome();

  return (
    <MessagePage
      title={t('invitation.mismatch.title')}
      tabTitle={t('invitation.mismatch.title')}
      notice={notice}
      text={
        <Trans
          t={t}
          i18nKey="invitation.mismatch.text"
          components={{ invited: email(invitedEmail), current: email(user.email) }}
        />
      }
    >
      {signOut.isError && <ErrorBox>{t('errors.signOutFailed', { ns: 'accounts' })}</ErrorBox>}
      {error && <ErrorBox>{errorText(tCommon, error)}</ErrorBox>}
      <div className="flex flex-wrap gap-2.5">
        <Button
          size="lg"
          aria-disabled={signOut.isPending}
          onClick={() => {
            if (!signOut.isSending()) signOut.mutate(user);
          }}
          className="aria-disabled:bg-link aria-disabled:cursor-progress"
        >
          <span aria-live="polite">
            {t(signOut.isPending ? 'accountMenu.signingOut' : 'accountMenu.signOut', {
              ns: 'accounts',
            })}
          </span>
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="border-input"
          onClick={() => {
            // They decided against it.
            forgetInvitation();
            void goHome({ replace: true });
          }}
        >
          {t('invitation.mismatch.home')}
        </Button>
      </div>
    </MessagePage>
  );
}
