import { zodResolver } from '@hookform/resolvers/zod';
import { saveProfileRequestSchema, type ProfileResponse } from '@loopline/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router';
import type { z } from 'zod';
import { ErrorBox } from '@/components/error-box.tsx';
import { FormField } from '@/components/form-field.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { Button } from '@/components/ui/button.tsx';
import { fieldRuleOf } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { firstLetter } from '@/lib/first-letter.ts';
import { companyPath, firstPageFor, type User } from './first-page.ts';
import { choicesOf, choicesSchema, fullStackState, specialtiesOf } from './profile-choices.ts';
import { PasswordSection } from './password-section.tsx';
import { forgetUserChanged, hasUserChanged } from './session.ts';
import { SpecialtiesField } from './specialties-field.tsx';
import { useCurrentUser } from './use-current-user.ts';
import { useProfile, useSaveProfile } from './use-profile.ts';

// `choices` and not `specialties`: "I don't code" is one of them.
const formSchema = saveProfileRequestSchema
  .omit({ specialties: true })
  .extend({ choices: choicesSchema });
type FormValues = z.infer<typeof formSchema>;

/**
 * At `/profile`: the step of a new user, outside a company. Later the profile has its place inside
 * the company, with the sidebar.
 */
export function FirstProfilePage() {
  const { data: user } = useCurrentUser();
  // Decided once, when the page opens: the first save completes the profile while this page is
  // still open, and "Continue" must then lead to the welcome page.
  const [companyId] = useState(() => (user?.profileCompleted === true ? user.companyId : null));
  if (companyId !== null) return <Navigate to={companyPath(companyId, '/profile')} replace />;
  return <ProfilePage />;
}

/** `children`: more sections, after the password. */
export function ProfilePage({ children }: { children?: ReactNode }) {
  const { data: user } = useCurrentUser();
  // RequireUser is around this page, so there always is one.
  return user ? <ProfileOf user={user}>{children}</ProfileOf> : null;
}

function ProfileOf({ user, children }: { user: User; children: ReactNode }) {
  const { t } = useTranslation(['accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const { data: profile, error, isFetching, isFetchedAfterMount, refetch } = useProfile(user.id);

  return (
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${t('profile.title')} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{t('profile.title')}</h1>
      <p className="text-muted-foreground mt-1.5 leading-6.5">{t('profile.intro')}</p>

      {/* The form is filled once, so never from an older answer that is still remembered. */}
      {isFetchedAfterMount && profile?.user.id === user.id ? (
        <>
          <ProfileForm user={user} profile={profile} />
          {/* Not in the first step of a new user, who has just chosen a password. */}
          {profile.user.profileCompleted && <PasswordSection user={profile.user} />}
          {children}
        </>
      ) : error && !isFetching ? (
        <div className="mt-5.5 flex flex-col items-start gap-4">
          <ErrorBox>{errorText(tCommon, error)}</ErrorBox>
          <Button variant="outline" onClick={() => void refetch()}>
            {t('code.tryAgain')}
          </Button>
        </div>
      ) : (
        <p role="status" className="text-muted-foreground mt-5.5">
          {t('code.loading')}
        </p>
      )}
    </div>
  );
}

/** `profile` is what was saved when the page opened, and `user` is what is saved now. */
function ProfileForm({ user, profile }: { user: User; profile: ProfileResponse }) {
  const { t } = useTranslation('accounts');
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Whose form this is. Remembered, so it can never become somebody else's (D147).
  const [openedFor] = useState(profile.user.id);
  // Remembered by this page alone. Whoever opens it again later does not see the message.
  const [userChanged] = useState(() => hasUserChanged(queryClient));
  useEffect(() => {
    forgetUserChanged(queryClient);
  }, [queryClient]);

  const save = useSaveProfile();
  const [saved, setSaved] = useState(false);
  // The user can go on typing while the form is sent. Then not everything is saved.
  const changedSinceSend = useRef(false);

  const { register, control, handleSubmit, setError, setValue, formState } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: profile.user.name, choices: choicesOf(profile) },
  });
  const choices = useWatch({ control, name: 'choices' });
  const isFirstSave = !profile.user.profileCompleted;

  function send({ name, choices: chosen }: FormValues) {
    if (save.isSending()) return;
    changedSinceSend.current = false;
    setSaved(false);
    save.mutate(
      { userId: openedFor, name, specialties: specialtiesOf(chosen) },
      {
        onSuccess: (answer) => {
          if (changedSinceSend.current) return;
          if (isFirstSave) {
            void navigate(firstPageFor(answer.user));
            return;
          }
          // Without the spaces around it, as it was saved.
          setValue('name', answer.user.name);
          setSaved(true);
        },
        onError: (error) => {
          const rule = fieldRuleOf(error, 'name');
          if (rule !== undefined) setError('name', { type: rule }, { shouldFocus: true });
        },
      },
    );
  }

  // The form keeps the broken rule and not a text, so the text follows a language switch.
  const nameRule = formState.errors.name?.type;

  return (
    <>
      {userChanged && save.isIdle && (
        <div className="mt-5.5">
          <ErrorBox>{t('errors.userChanged', { name: user.name })}</ErrorBox>
        </div>
      )}

      <div className="mt-5.5 flex items-center gap-3.5">
        <span
          aria-hidden="true"
          className="bg-accent text-accent-strong flex size-13 shrink-0 items-center justify-center rounded-full text-xl font-semibold"
        >
          {firstLetter(user.name)}
        </span>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="min-w-0 text-lg font-semibold wrap-anywhere">{user.name}</span>
          {fullStackState(choices) === 'all' && (
            <span
              data-testid="full-stack-badge"
              className="bg-accent text-accent-strong rounded-md px-2.5 text-sm/6.5 font-semibold"
            >
              {t('profile.choices.fullStack.title')}
            </span>
          )}
        </div>
      </div>

      {/* noValidate: our own messages instead of the browser's. */}
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(send)(event)}
        // Every field in the form arrives here too.
        onChange={() => {
          changedSinceSend.current = true;
          setSaved(false);
        }}
        className="mt-5.5 flex flex-col gap-5.5"
      >
        <FormField
          label={t('profile.name')}
          error={
            nameRule && t(nameRule === 'too_big' ? 'errors.nameTooLong' : 'errors.nameRequired')
          }
          autoComplete="name"
          {...register('name')}
        />
        <Controller
          control={control}
          name="choices"
          render={({ field, fieldState }) => (
            <SpecialtiesField
              value={field.value}
              onChange={field.onChange}
              firstRef={field.ref}
              error={fieldState.error && t('errors.nothingChosen')}
            />
          )}
        />
        {save.error && fieldRuleOf(save.error, 'name') === undefined && (
          <ErrorBox>{errorText(tCommon, save.error)}</ErrorBox>
        )}
        <div>
          <SubmitButton pending={save.isPending} pendingText={t('profile.saving')}>
            {t(isFirstSave ? 'profile.continue' : 'profile.save')}
          </SubmitButton>
          {/* Always on the page: a screen reader only reads changes inside a part it knows. */}
          <p role="status" className="text-center text-sm/5.5">
            {saved && <span className="mt-2.5 block">{t('profile.saved')}</span>}
          </p>
        </div>
      </form>
    </>
  );
}
