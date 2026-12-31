import { zodResolver } from '@hookform/resolvers/zod';
import { isLocale, passwordResetRequestSchema } from '@loopline/shared';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import type { z } from 'zod';
import { ErrorBox } from '@/components/error-box.tsx';
import { FormField } from '@/components/form-field.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { ApiError } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { AfterSignIn } from './after-sign-in.tsx';
import { readFormState, type FormState } from './form-state.ts';
import { useCurrentUser } from './use-current-user.ts';
import { usePasswordReset } from './use-password-reset.ts';

// The language is not a field: it is the language of the page.
const formSchema = passwordResetRequestSchema.omit({ locale: true });
type FormValues = z.infer<typeof formSchema>;

/** Asks for the email. Nothing here may say whether it has an account (D153). */
export function PasswordResetPage() {
  const { t, i18n } = useTranslation(['accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const entered = readFormState(useLocation().state);
  const { data: user } = useCurrentUser();
  const reset = usePasswordReset();
  const { register, handleSubmit, control, formState } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: entered.email ?? '' },
  });
  const typedEmail = useWatch({ control, name: 'email' });

  if (user) return <AfterSignIn user={user} entered={entered} />;

  async function openCodePage(email: string) {
    const state: FormState = { email, returnTo: entered.returnTo, invited: entered.invited };
    // Also into this page's own place in the history, for the Back button of the browser.
    await navigate('/password-reset', { replace: true, state });
    await navigate('/password-reset/code', { state });
  }

  function send({ email }: FormValues) {
    if (reset.isSending()) return;
    const locale = isLocale(i18n.language) ? i18n.language : 'en';
    reset.mutate(
      { email, locale },
      {
        onSuccess: () => void openCodePage(email),
        onError: (error) => {
          // The request is saved and only the email is missing. The code page can try again.
          if (error instanceof ApiError && error.code === 'EMAIL_FAILED') void openCodePage(email);
        },
      },
    );
  }

  function boxText(): string | undefined {
    if (reset.error) return errorText(tCommon, reset.error);
    return entered.ended === true && reset.isIdle ? t('errors.passwordResetEnded') : undefined;
  }

  const box = boxText();

  return (
    <>
      <title>{`${t('passwordReset.title')} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{t('passwordReset.title')}</h1>
      <p className="text-muted-foreground mt-1.5 leading-6.5">{t('passwordReset.intro')}</p>

      {/* noValidate: our own messages instead of the browser's. */}
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(send)(event)}
        className="mt-5 flex flex-col gap-5"
      >
        {box !== undefined && <ErrorBox>{box}</ErrorBox>}
        <FormField
          label={t('passwordReset.email')}
          error={formState.errors.email && t('errors.emailInvalid')}
          type="email"
          // As in sign-up: written from left to right, at the start of the page's direction.
          dir="ltr"
          className="rtl:text-end"
          autoComplete="username"
          {...register('email')}
        />
        <div className="mt-0.5">
          <SubmitButton pending={reset.isPending} pendingText={t('code.sending')}>
            {t('passwordReset.submit')}
          </SubmitButton>
        </div>
      </form>

      <p className="text-muted-foreground mt-5.5 text-[15px]">
        <Link
          to="/sign-in"
          state={
            {
              email: typedEmail,
              returnTo: entered.returnTo,
              invited: entered.invited,
            } satisfies FormState
          }
          className="text-link font-medium underline underline-offset-4"
        >
          {t('passwordReset.backToSignIn')}
        </Link>
      </p>
    </>
  );
}
