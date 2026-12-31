import { zodResolver } from '@hookform/resolvers/zod';
import { signInRequestSchema, type SignInRequest } from '@loopline/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { FormField } from '@/components/form-field.tsx';
import { PasswordField } from '@/components/password-field.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { ApiError } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { AfterSignIn } from './after-sign-in.tsx';
import { readFormState, type FormState } from './form-state.ts';
import { InvitedBox } from './invited-box.tsx';
import { forgetSessionEnded, hasSessionEnded } from './session.ts';
import { useCurrentUser } from './use-current-user.ts';
import { useSignIn } from './use-sign-in.ts';

export function SignInPage() {
  const { t } = useTranslation(['accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const entered = readFormState(useLocation().state);
  const { data: user } = useCurrentUser();
  const signIn = useSignIn();
  const queryClient = useQueryClient();
  // Remembered by this page alone. Whoever opens it again later does not see the message.
  const [sessionEnded] = useState(() => hasSessionEnded(queryClient));
  useEffect(() => {
    forgetSessionEnded(queryClient);
  }, [queryClient]);
  const { register, handleSubmit, control, formState } = useForm<SignInRequest>({
    resolver: zodResolver(signInRequestSchema),
    defaultValues: { email: entered.email ?? '', password: '' },
  });
  const typedEmail = useWatch({ control, name: 'email' });

  // Also the way out on a known device, because useSignIn saves the user.
  if (user) return <AfterSignIn user={user} entered={entered} />;

  async function openCodePage(email: string) {
    const state: FormState = { email, returnTo: entered.returnTo, invited: entered.invited };
    // Also into this page's own place in the history, for the Back button of the browser.
    await navigate('/sign-in', { replace: true, state });
    await navigate('/sign-in/code', { state });
  }

  function send(values: SignInRequest) {
    if (signIn.isSending()) return;
    signIn.mutate(values, {
      onSuccess: (answer) => {
        if (answer.status === 'code_required') void openCodePage(values.email);
      },
      onError: (error) => {
        // The password was correct and only the email is missing. The code page can try again.
        if (error instanceof ApiError && error.code === 'EMAIL_FAILED') {
          void openCodePage(values.email);
        }
      },
    });
  }

  function boxText(): string | undefined {
    const { error } = signIn;
    if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') {
      return t('errors.invalidCredentials');
    }
    if (error) return errorText(tCommon, error);
    if (!signIn.isIdle) return undefined;
    if (sessionEnded) return t('errors.sessionEnded');
    return entered.ended === true ? t('errors.signInEnded') : undefined;
  }

  const box = boxText();
  const passwordRule = formState.errors.password?.type;

  return (
    <>
      <title>{`${t('signIn.title')} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{t('signIn.title')}</h1>

      {/* noValidate: our own messages instead of the browser's. */}
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(send)(event)}
        className="mt-5.5 flex flex-col gap-5"
      >
        {box !== undefined && <ErrorBox>{box}</ErrorBox>}
        <InvitedBox entered={entered} form="signIn" />
        <FormField
          label={t('signIn.email')}
          error={formState.errors.email && t('errors.emailInvalid')}
          type="email"
          // As in sign-up: written from left to right, at the start of the page's direction.
          dir="ltr"
          className="rtl:text-end"
          // Tells a password manager that this is the name of the saved account.
          autoComplete="username"
          {...register('email')}
        />
        <PasswordField
          label={t('signIn.password')}
          error={
            passwordRule &&
            t(passwordRule === 'too_big' ? 'errors.passwordTooLong' : 'errors.passwordRequired')
          }
          autoComplete="current-password"
          {...register('password')}
        />
        <p className="text-[15px]">
          <Link
            to="/password-reset"
            state={
              {
                email: typedEmail,
                returnTo: entered.returnTo,
                invited: entered.invited,
              } satisfies FormState
            }
            className="text-link font-medium underline underline-offset-4"
          >
            {t('signIn.forgotPassword')}
          </Link>
        </p>
        <div className="mt-0.5">
          <SubmitButton pending={signIn.isPending} pendingText={t('signIn.submitting')}>
            {t('signIn.submit')}
          </SubmitButton>
        </div>
      </form>

      <p className="text-muted-foreground mt-5.5 text-[15px]">
        {t('signIn.noAccount')}{' '}
        <Link
          to="/sign-up"
          state={
            {
              email: typedEmail,
              returnTo: entered.returnTo,
              invited: entered.invited,
            } satisfies FormState
          }
          className="text-link font-medium underline underline-offset-4"
        >
          {t('signIn.createAccount')}
        </Link>
      </p>
    </>
  );
}
