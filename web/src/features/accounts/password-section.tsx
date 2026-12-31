import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordRequestSchema, type ChangePasswordRequest } from '@loopline/shared';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ErrorBox } from '@/components/error-box.tsx';
import { PasswordField } from '@/components/password-field.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { Button } from '@/components/ui/button.tsx';
import { ApiError, fieldRuleOf } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import type { User } from './first-page.ts';
import { useChangePassword } from './use-change-password.ts';
import { useNewPasswordText } from './use-new-password-text.ts';

const QUIET_BUTTON = 'hover:bg-accent h-11.5 w-full border text-[15px] font-medium';

/** The last part of the profile page. The fields exist only while somebody is changing it. */
export function PasswordSection({ user }: { user: User }) {
  const { t } = useTranslation('accounts');
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);
  // The keyboard focus goes back to the button that opened the form, but not when the page opens.
  const [wasOpen, setWasOpen] = useState(false);

  function close(isChanged: boolean) {
    setOpen(false);
    setChanged(isChanged);
  }

  return (
    <section aria-labelledby={headingId} className="mt-9 border-t pt-7">
      <h2 id={headingId} className="text-xl leading-7 font-semibold">
        {t('passwordChange.title')}
      </h2>
      {open ? (
        <PasswordForm
          user={user}
          onChanged={() => {
            close(true);
          }}
          onCancel={() => {
            close(false);
          }}
        />
      ) : (
        <Button
          variant="secondary"
          size="lg"
          autoFocus={wasOpen}
          onClick={() => {
            setOpen(true);
            setWasOpen(true);
            setChanged(false);
          }}
          className={`mt-4 ${QUIET_BUTTON}`}
        >
          {t('passwordChange.open')}
        </Button>
      )}
      {/* Always on the page: a screen reader only reads changes inside a part it knows. */}
      <p role="status" className="text-center text-sm/5.5">
        {changed && <span className="mt-2.5 block">{t('passwordChange.changed')}</span>}
      </p>
    </section>
  );
}

function PasswordForm(props: { user: User; onChanged: () => void; onCancel: () => void }) {
  const { user, onChanged, onCancel } = props;
  const { t } = useTranslation('accounts');
  const { t: tCommon } = useTranslation();
  const forgotId = useId();
  // Whose form this is. Remembered, so it can never become somebody else's (D147).
  const [openedFor] = useState(user.id);
  const change = useChangePassword();
  const newPasswordText = useNewPasswordText();

  const { register, handleSubmit, setError, clearErrors, formState } =
    useForm<ChangePasswordRequest>({
      resolver: zodResolver(changePasswordRequestSchema),
      defaultValues: { currentPassword: '', password: '' },
      // Not on every key: "Use at least 8 characters" while the user types them would only disturb.
      reValidateMode: 'onSubmit',
    });

  function send(passwords: ChangePasswordRequest) {
    if (change.isSending()) return;
    change.mutate(
      { userId: openedFor, ...passwords },
      {
        onSuccess: onChanged,
        onError: (error) => {
          // The user stays signed in: only UNAUTHENTICATED ends the session.
          if (isWrongPassword(error)) {
            setError('currentPassword', { type: 'INVALID_CREDENTIALS' }, { shouldFocus: true });
          }
          const rule = fieldRuleOf(error, 'password');
          if (rule !== undefined) setError('password', { type: rule }, { shouldFocus: true });
        },
      },
    );
  }

  // The form keeps the broken rule and not a text, so the text follows a language switch.
  const currentRule = formState.errors.currentPassword?.type;
  const newRule = formState.errors.password?.type;
  const boxError =
    change.error !== null &&
    !isWrongPassword(change.error) &&
    fieldRuleOf(change.error, 'password') === undefined
      ? change.error
      : undefined;

  return (
    // noValidate: our own messages instead of the browser's.
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(send)(event)}
      className="mt-1.5 flex flex-col gap-5.5"
    >
      <p className="text-muted-foreground leading-6.5">{t('passwordChange.intro')}</p>
      {/* Not for people: it tells a password manager which account to update. */}
      <input type="text" autoComplete="username" value={user.email} readOnly hidden />
      <div>
        <PasswordField
          label={t('passwordChange.current')}
          error={
            currentRule &&
            t(
              currentRule === 'INVALID_CREDENTIALS'
                ? 'errors.currentPasswordWrong'
                : 'errors.passwordRequired',
            )
          }
          aria-describedby={forgotId}
          autoComplete="current-password"
          autoFocus
          {...register('currentPassword', {
            onChange: () => {
              clearErrors('currentPassword');
            },
          })}
        />
        <p id={forgotId} className="text-muted-foreground mt-1.5 text-sm/5.5">
          {t('passwordChange.forgot')}
        </p>
      </div>
      <PasswordField
        label={t('passwordChange.new')}
        hint={t('signUp.passwordHint')}
        error={newRule && newPasswordText(newRule)}
        autoComplete="new-password"
        {...register('password', {
          onChange: () => {
            clearErrors('password');
          },
        })}
      />
      {boxError && <ErrorBox>{errorText(tCommon, boxError)}</ErrorBox>}
      <div className="flex flex-col gap-3">
        <SubmitButton pending={change.isPending} pendingText={t('passwordChange.saving')}>
          {t('passwordChange.save')}
        </SubmitButton>
        <Button
          type="button"
          variant="secondary"
          size="lg"
          // While it is sent, closing would hide whether the password was changed.
          aria-disabled={change.isPending}
          onClick={() => {
            if (!change.isSending()) onCancel();
          }}
          className={`aria-disabled:text-muted-foreground aria-disabled:hover:bg-secondary aria-disabled:cursor-default ${QUIET_BUTTON}`}
        >
          {t('passwordChange.cancel')}
        </Button>
      </div>
    </form>
  );
}

function isWrongPassword(error: Error): boolean {
  return error instanceof ApiError && error.code === 'INVALID_CREDENTIALS';
}
