import { Trans, useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { ApiError } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { CodeForm } from './code-form.tsx';
import { firstPageFor } from './first-page.ts';
import { readSignUpState, type SignUpState } from './sign-up-state.ts';
import { useCurrentUser } from './use-current-user.ts';
import { useSignUpCode } from './use-sign-up-code.ts';

const isNotFound = (error: Error | null) => error instanceof ApiError && error.code === 'NOT_FOUND';

export function SignUpCodePage() {
  const { t } = useTranslation(['accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const entered = readSignUpState(useLocation().state);
  const { data: user, isPending: checkingUser } = useCurrentUser();
  const { openSignUp, verify, resend, isBusy } = useSignUpCode();
  const { data, dataUpdatedAt } = openSignUp;

  // Also the way out after the correct code, because useSignUpCode saves the user. `replace` puts
  // the next page in the place of this one in the history, so Back does not return here.
  if (user) return <Navigate to={firstPageFor(user)} replace />;

  // What the form shows again. Its address in the history has the same values.
  const back: SignUpState = { ...entered, email: data?.email ?? entered.email };

  const ended = [openSignUp.error, verify.error, resend.error].some(isNotFound);
  // Wait for the answer about the user: for somebody who is signed in, nothing has "ended".
  if (ended && !checkingUser) {
    return (
      <Navigate to="/sign-up" replace state={{ ...back, ended: true } satisfies SignUpState} />
    );
  }

  return (
    <>
      <title>{`${t('code.title')} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{t('code.title')}</h1>

      {data ? (
        <>
          <CodeForm
            intro={
              <Trans
                t={t}
                i18nKey={data.emailFailed ? 'code.introFailed' : 'code.intro'}
                components={{
                  email: (
                    <strong dir="ltr" className="text-foreground font-semibold">
                      {data.email}
                    </strong>
                  ),
                }}
              />
            }
            emailFailed={data.emailFailed}
            resendInSeconds={data.resendInSeconds}
            waitStartedAt={dataUpdatedAt}
            verify={verify}
            resend={resend}
            isBusy={isBusy}
          />
          <p className="text-muted-foreground mt-5.5 text-[15px]">
            {t('code.wrongEmail')}{' '}
            <Link
              to="/sign-up"
              replace
              state={back}
              className="text-link font-medium underline underline-offset-4"
            >
              {t('code.goBack')}
            </Link>
          </p>
        </>
      ) : openSignUp.error && !isNotFound(openSignUp.error) ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void openSignUp.refetch();
          }}
          className="mt-5.5 flex flex-col gap-5.5"
        >
          <ErrorBox>{errorText(tCommon, openSignUp.error)}</ErrorBox>
          <SubmitButton pending={openSignUp.isFetching} pendingText={t('code.loading')}>
            {t('code.tryAgain')}
          </SubmitButton>
        </form>
      ) : (
        <p role="status" className="text-muted-foreground mt-1.5 leading-6.5">
          {t('code.loading')}
        </p>
      )}
    </>
  );
}
