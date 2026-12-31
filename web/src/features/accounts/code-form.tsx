import { zodResolver } from '@hookform/resolvers/zod';
import { confirmPasswordResetRequestSchema, verifyCodeRequestSchema } from '@loopline/shared';
import { useId, useState, type ReactNode } from 'react';
import { useController, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ErrorBox } from '@/components/error-box.tsx';
import { FormField } from '@/components/form-field.tsx';
import { PasswordField } from '@/components/password-field.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { Button } from '@/components/ui/button.tsx';
import { ApiError, fieldRuleOf } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { normalizeCode } from './normalize-code.ts';
import { useCountdown } from './use-countdown.ts';
import { useNewPasswordText } from './use-new-password-text.ts';
import type { CodeInput } from './use-open-code.ts';

// Without the password field its value stays empty, and is never sent.
const codeOnlySchema = verifyCodeRequestSchema.extend({ password: z.literal('') });

/** The part of a React Query mutation that this form uses. */
type Action<Input> = {
  mutate: (
    input: Input,
    callbacks: { onSuccess?: () => void; onError?: (error: Error) => void },
  ) => void;
  reset: () => void;
  isPending: boolean;
  error: Error | null;
};

export type CodeFormProps = {
  /** The text above the field. */
  intro: ReactNode;
  /** Also asks for a new password, and sends both together. */
  withNewPassword: boolean;
  /** The last email could not be sent: no code to type, only "Try again". */
  emailFailed: boolean;
  /** A new code may be sent this many seconds after `waitStartedAt`. */
  resendInSeconds: number;
  waitStartedAt: number;
  verify: Action<CodeInput>;
  resend: Action<void>;
  isBusy: () => boolean;
};

// These have their own place on the page. Every other error goes into the red box. NOT_FOUND is
// here because the page then leaves.
const SHOWN_ELSEWHERE = [
  'CODE_INVALID',
  'CODE_EXPIRED',
  'RESEND_TOO_SOON',
  'EMAIL_FAILED',
  'NOT_FOUND',
];

const codeOf = (error: Error | null) => (error instanceof ApiError ? error.code : undefined);

/** 42 becomes 0:42. */
const clockText = (seconds: number) =>
  `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;

/** Typing an emailed code, for a password reset also the new password, and asking for a new code. */
export function CodeForm(props: CodeFormProps) {
  const { intro, withNewPassword, emailFailed, verify, resend, isBusy } = props;
  const { t } = useTranslation('accounts');
  const { t: tCommon } = useTranslation();
  const introId = useId();
  const secondsLeft = useCountdown(props.waitStartedAt, props.resendInSeconds);
  const [newCodeSent, setNewCodeSent] = useState(false);

  const passwordText = useNewPasswordText();

  const form = useForm({
    resolver: zodResolver(withNewPassword ? confirmPasswordResetRequestSchema : codeOnlySchema),
    defaultValues: { code: '', password: '' },
    // Not on every key: "Enter all 6 digits" while the user types them would only disturb.
    reValidateMode: 'onSubmit',
  });
  const { control, handleSubmit, setError, clearErrors, setValue, setFocus } = form;
  const { field, fieldState } = useController({ name: 'code', control });
  const expired = fieldState.error?.type === 'CODE_EXPIRED';
  const passwordRule = form.formState.errors.password?.type;

  function sendNewCode() {
    if (secondsLeft > 0 || isBusy()) return;
    verify.reset();
    setNewCodeSent(false);
    resend.mutate(undefined, {
      onSuccess: () => {
        setValue('code', '');
        clearErrors('code');
        setNewCodeSent(true);
        // After "Try again" the field is not on the page yet. There, autoFocus does it.
        setFocus('code');
      },
      onError: (error) => {
        // There is a newer code than the one that stopped working, so let the user type it.
        if (codeOf(error) === 'RESEND_TOO_SOON') clearErrors('code');
      },
    });
  }

  function checkCode({ code, password }: { code: string; password: string }) {
    if (isBusy()) return;
    resend.reset();
    setNewCodeSent(false);
    verify.mutate(withNewPassword ? { code, password } : { code }, {
      onError: (error) => {
        const type = codeOf(error);
        if (type === 'CODE_INVALID' || type === 'CODE_EXPIRED') {
          setError('code', { type }, { shouldFocus: true });
        }
        // The code was not checked, so it still works and stays in its field.
        const rule = fieldRuleOf(error, 'password');
        if (rule !== undefined) setError('password', { type: rule }, { shouldFocus: true });
      },
    });
  }

  /** The form stores the code of the error and not a text, so the text follows a language switch. */
  function fieldError(): string | undefined {
    switch (fieldState.error?.type) {
      case undefined:
        return undefined;
      case 'CODE_INVALID':
        return t('errors.codeInvalid');
      case 'CODE_EXPIRED':
        return t('errors.codeExpired');
      default:
        return t('errors.codeIncomplete');
    }
  }

  const boxError = [verify.error, resend.error].find(
    (error) =>
      error !== null &&
      !SHOWN_ELSEWHERE.includes(codeOf(error) ?? '') &&
      fieldRuleOf(error, 'password') === undefined,
  );
  const introText = (
    <p id={introId} className="text-muted-foreground mt-1.5 leading-6.5 wrap-anywhere">
      {intro}
    </p>
  );

  if (emailFailed) {
    return (
      <>
        {introText}
        <div className="mt-5.5 flex flex-col gap-5.5">
          <ErrorBox>{boxError ? errorText(tCommon, boxError) : t('code.emailFailed')}</ErrorBox>
          <SendButton pending={resend.isPending} secondsLeft={secondsLeft} onClick={sendNewCode}>
            {{ ready: t('code.tryAgain'), waiting: (time) => t('code.sendNewIn', { time }) }}
          </SendButton>
        </div>
      </>
    );
  }

  return (
    <>
      {introText}
      <form
        noValidate
        onSubmit={(event) => {
          // Enter in the field arrives here too, even when there is no Confirm button.
          if (expired) event.preventDefault();
          else void handleSubmit(checkCode)(event);
        }}
        className="mt-5 flex flex-col gap-5.5"
      >
        <div>
          <FormField
            label={t('code.label')}
            error={fieldError()}
            aria-describedby={introId}
            // A phone shows its number keys, and offers the code from the message.
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            autoFocus
            readOnly={expired}
            // Digits are read from left to right in Arabic too.
            dir="ltr"
            frameClassName="h-15"
            // The letter spacing also comes after the last digit. The same space before the first
            // one keeps the digits in the middle.
            className="placeholder:text-muted-foreground ps-[calc(0.875rem+0.42em)] text-center text-[28px] font-medium tracking-[0.42em]"
            {...field}
            onChange={(event) => {
              field.onChange(normalizeCode(event.target.value));
              clearErrors('code');
              setNewCodeSent(false);
            }}
          />
          {/* Always on the page: a screen reader only reads changes inside a part it knows. */}
          <p role="status" className="text-sm/5.5">
            {newCodeSent && <span className="mt-1.5 block">{t('code.newCodeSent')}</span>}
          </p>
        </div>

        {withNewPassword && (
          <PasswordField
            label={t('passwordReset.password')}
            hint={t('signUp.passwordHint')}
            error={passwordRule && passwordText(passwordRule)}
            autoComplete="new-password"
            {...form.register('password', {
              onChange: () => {
                clearErrors('password');
              },
            })}
          />
        )}

        {boxError && <ErrorBox>{errorText(tCommon, boxError)}</ErrorBox>}

        {expired ? (
          <SendButton pending={resend.isPending} secondsLeft={secondsLeft} onClick={sendNewCode}>
            {{ ready: t('code.sendNew'), waiting: (time) => t('code.sendNewIn', { time }) }}
          </SendButton>
        ) : (
          <>
            <SubmitButton
              pending={verify.isPending}
              pendingText={t(withNewPassword ? 'passwordReset.saving' : 'code.checking')}
            >
              {t(withNewPassword ? 'passwordReset.save' : 'code.confirm')}
            </SubmitButton>
            <SendButton
              secondary
              pending={resend.isPending}
              secondsLeft={secondsLeft}
              onClick={sendNewCode}
            >
              {{ ready: t('code.resend'), waiting: (time) => t('code.resendIn', { time }) }}
            </SendButton>
          </>
        )}
      </form>
    </>
  );
}

/** Sends a new code. Until that is allowed it is grey, and shows the time that is left. */
function SendButton(props: {
  pending: boolean;
  secondsLeft: number;
  onClick: () => void;
  /** The grey button under Confirm. */
  secondary?: boolean;
  children: { ready: string; waiting: (time: string) => string };
}) {
  const { pending, secondsLeft, onClick, secondary = false, children } = props;
  const { t } = useTranslation('accounts');
  const waiting = secondsLeft > 0;
  const grey = secondary || (waiting && !pending);

  return (
    <>
      <Button
        type="button"
        size="lg"
        variant={grey ? 'secondary' : 'default'}
        // aria-disabled and not disabled: a disabled button loses the keyboard focus.
        aria-disabled={pending || waiting}
        onClick={onClick}
        className={
          grey
            ? 'aria-disabled:text-muted-foreground hover:bg-accent aria-disabled:hover:bg-secondary h-11.5 w-full border text-[15px] font-medium aria-disabled:cursor-default'
            : 'aria-disabled:bg-link w-full aria-disabled:cursor-progress'
        }
      >
        {pending
          ? t('code.sending')
          : waiting
            ? children.waiting(clockText(secondsLeft))
            : children.ready}
      </Button>
      <span role="status" className="sr-only">
        {pending ? t('code.sending') : ''}
      </span>
    </>
  );
}
