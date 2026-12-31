import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { ApiError } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { CodeForm } from './code-form.tsx';
import { firstPageFor } from './first-page.ts';
import { readFormState, type FormState } from './form-state.ts';
import { useCurrentUser } from './use-current-user.ts';
import { useOpenCode, type CodeFlow } from './use-open-code.ts';

const isNotFound = (error: Error | null) => error instanceof ApiError && error.code === 'NOT_FOUND';

/**
 * The page for an emailed code. Signing up, a new device and a password reset differ only in these
 * props, and the last one also asks for the new password.
 */
export function CodePage(props: {
  flow: CodeFlow;
  title: string;
  /** The keys of the text above the field: after a sent email, and after a failed one. */
  introKeys:
    | { sent: 'code.intro'; failed: 'code.introFailed' }
    | { sent: 'newDevice.intro'; failed: 'newDevice.introFailed' }
    | { sent: 'passwordReset.codeIntro'; failed: 'code.introFailed' };
  /** The line under the form. It gets what the form in front of this page shows again. */
  footer: (back: FormState) => ReactNode;
}) {
  const { flow, title, introKeys, footer } = props;
  const { t } = useTranslation(['accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const entered = readFormState(useLocation().state);
  const { data: user, isPending: checkingUser } = useCurrentUser();
  const { openCode, verify, resend, isBusy } = useOpenCode(flow);
  const { data, dataUpdatedAt } = openCode;

  // Also the way out after the correct code, because useOpenCode saves the user. `replace` puts
  // the next page in the place of this one in the history, so Back does not return here.
  if (user) return <Navigate to={firstPageFor(user, entered.returnTo)} replace />;

  // What the form shows again. Its address in the history has the same values.
  const back: FormState = { ...entered, email: data?.email ?? entered.email };

  const ended = [openCode.error, verify.error, resend.error].some(isNotFound);
  // Wait for the answer about the user: for somebody who is signed in, nothing has "ended".
  if (ended && !checkingUser) {
    return (
      <Navigate to={`/${flow}`} replace state={{ ...back, ended: true } satisfies FormState} />
    );
  }

  return (
    <>
      <title>{`${title} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{title}</h1>

      {data ? (
        <>
          <CodeForm
            intro={
              <Trans
                t={t}
                i18nKey={data.emailFailed ? introKeys.failed : introKeys.sent}
                components={{
                  email: (
                    <strong dir="ltr" className="text-foreground font-semibold">
                      {data.email}
                    </strong>
                  ),
                }}
              />
            }
            withNewPassword={flow === 'password-reset'}
            emailFailed={data.emailFailed}
            resendInSeconds={data.resendInSeconds}
            waitStartedAt={dataUpdatedAt}
            verify={verify}
            resend={resend}
            isBusy={isBusy}
          />
          <p className="text-muted-foreground mt-5.5 text-[15px]">{footer(back)}</p>
        </>
      ) : openCode.error && !isNotFound(openCode.error) ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void openCode.refetch();
          }}
          className="mt-5.5 flex flex-col gap-5.5"
        >
          <ErrorBox>{errorText(tCommon, openCode.error)}</ErrorBox>
          <SubmitButton pending={openCode.isFetching} pendingText={t('code.loading')}>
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
