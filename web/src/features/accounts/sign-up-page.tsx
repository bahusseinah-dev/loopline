import { zodResolver } from '@hookform/resolvers/zod';
import { isLocale, signUpRequestSchema } from '@loopline/shared';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import type { z } from 'zod';
import { ErrorBox } from '@/components/error-box.tsx';
import { FormField } from '@/components/form-field.tsx';
import { PasswordField } from '@/components/password-field.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { ApiError } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { AfterSignIn } from './after-sign-in.tsx';
import { readFormState, type FormState } from './form-state.ts';
import { InvitedBox } from './invited-box.tsx';
import { useCurrentUser } from './use-current-user.ts';
import { useNewPasswordText } from './use-new-password-text.ts';
import { useSignUp } from './use-sign-up.ts';

// The language is not a field: it is the language of the page.
const formSchema = signUpRequestSchema.omit({ locale: true });
type FormValues = z.infer<typeof formSchema>;

const FIELDS = ['name', 'email', 'password'] as const;

/** The server's errors that belong under a field, in the order of the page. */
function fieldErrorsOf(error: Error | null): { field: keyof FormValues; rule: string }[] {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION') return [];
  return FIELDS.flatMap((field) => {
    const found = error.fields.find(({ path }) => path === field);
    return found === undefined ? [] : [{ field, rule: found.rule }];
  });
}

/**
 * The errors under the fields. The form stores the broken rule ('too_small') and not a text, so
 * the text follows a language switch. The rule comes from Zod here, or from the server.
 */
function useFieldTexts() {
  const { t } = useTranslation('accounts');
  return {
    name: (rule: string) => t(rule === 'too_big' ? 'errors.nameTooLong' : 'errors.nameRequired'),
    email: () => t('errors.emailInvalid'),
    password: useNewPasswordText(),
  };
}

export function SignUpPage() {
  const { t, i18n } = useTranslation(['accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const entered = readFormState(useLocation().state);
  const { data: user } = useCurrentUser();
  const signUp = useSignUp();
  const texts = useFieldTexts();
  const { register, handleSubmit, setError, control, formState } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: entered.name ?? '', email: entered.email ?? '', password: '' },
  });
  const typedEmail = useWatch({ control, name: 'email' });

  if (user) return <AfterSignIn user={user} entered={entered} />;

  async function openCodePage({ name, email }: FormValues) {
    const state: FormState = { name, email, returnTo: entered.returnTo, invited: entered.invited };
    // Also into this page's own place in the history, for the Back button of the browser.
    await navigate('/sign-up', { replace: true, state });
    await navigate('/sign-up/code', { state });
  }

  function send(values: FormValues) {
    if (signUp.isSending()) return;
    const locale = isLocale(i18n.language) ? i18n.language : 'en';

    signUp.mutate(
      { ...values, locale },
      {
        onSuccess: () => void openCodePage(values),
        onError: (error) => {
          // The sign-up is saved and only the email is missing. The code page offers to try again.
          if (error instanceof ApiError && error.code === 'EMAIL_FAILED') {
            void openCodePage(values);
            return;
          }
          for (const [index, { field, rule }] of fieldErrorsOf(error).entries()) {
            setError(field, { type: rule }, { shouldFocus: index === 0 });
          }
        },
      },
    );
  }

  const errorOf = (field: keyof FormValues) => {
    const rule = formState.errors[field]?.type;
    return rule === undefined ? undefined : texts[field](rule);
  };
  const showBox = signUp.error !== null && fieldErrorsOf(signUp.error).length === 0;

  const showEnded = entered.ended === true && signUp.isIdle;

  return (
    <>
      <title>{`${t('signUp.title')} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{t('signUp.title')}</h1>

      {/* noValidate: our own messages instead of the browser's. */}
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(send)(event)}
        className="mt-5.5 flex flex-col gap-5"
      >
        {showEnded && <ErrorBox>{t('errors.signUpEnded')}</ErrorBox>}
        <InvitedBox entered={entered} form="signUp" />
        <FormField
          label={t('signUp.name')}
          error={errorOf('name')}
          autoComplete="name"
          {...register('name')}
        />
        {/* An email is always written from left to right. On an Arabic page it still starts at
            the right side of the field, like the other fields. */}
        <FormField
          label={t('signUp.email')}
          error={errorOf('email')}
          type="email"
          dir="ltr"
          className="rtl:text-end"
          autoComplete="email"
          {...register('email')}
        />
        <PasswordField
          label={t('signUp.password')}
          hint={t('signUp.passwordHint')}
          error={errorOf('password')}
          autoComplete="new-password"
          {...register('password')}
        />
        {showBox && <ErrorBox>{errorText(tCommon, signUp.error)}</ErrorBox>}
        <div className="mt-0.5">
          <SubmitButton pending={signUp.isPending} pendingText={t('signUp.submitting')}>
            {t('signUp.submit')}
          </SubmitButton>
        </div>
      </form>

      <p className="text-muted-foreground mt-5.5 text-[15px]">
        {t('signUp.haveAccount')}{' '}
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
          {t('signUp.signIn')}
        </Link>
      </p>
    </>
  );
}
