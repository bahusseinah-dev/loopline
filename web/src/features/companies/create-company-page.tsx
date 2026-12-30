import { zodResolver } from '@hookform/resolvers/zod';
import { createCompanyRequestSchema, type CreateCompanyRequest } from '@loopline/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { FormField } from '@/components/form-field.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { firstPageFor, type User } from '@/features/accounts/first-page.ts';
import { forgetUserChanged, hasUserChanged } from '@/features/accounts/session.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { fieldRuleOf } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { useCreateCompany } from './use-create-company.ts';

/** Also for somebody who has a company already: the server allows several. */
export function CreateCompanyPage() {
  const { data: user } = useCurrentUser();
  // RequireUser is around this page, so there always is one.
  return user ? <CreateCompanyForm user={user} /> : null;
}

function CreateCompanyForm({ user }: { user: User }) {
  const { t } = useTranslation(['companies', 'common']);
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Whose form this is. Remembered, so it can never become somebody else's (D147).
  const [openedFor] = useState(user.id);
  // Remembered by this page alone. Whoever opens it again later does not see the message.
  const [userChanged] = useState(() => hasUserChanged(queryClient));
  useEffect(() => {
    forgetUserChanged(queryClient);
  }, [queryClient]);

  const create = useCreateCompany();
  const { register, handleSubmit, setError, formState } = useForm<CreateCompanyRequest>({
    resolver: zodResolver(createCompanyRequestSchema),
    defaultValues: { name: '' },
  });

  function send({ name }: CreateCompanyRequest) {
    if (create.isSending()) return;
    create.mutate(
      { userId: openedFor, name },
      {
        // In the place of this page in the history, so Back does not open the form again.
        onSuccess: (answer) => void navigate(firstPageFor(answer.user), { replace: true }),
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
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${t('create.title')} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{t('create.title')}</h1>
      <p className="text-muted-foreground mt-1.5 leading-6.5">{t('create.intro')}</p>

      {/* noValidate: our own messages instead of the browser's. */}
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(send)(event)}
        className="mt-5.5 flex flex-col gap-5.5"
      >
        {userChanged && create.isIdle && (
          <ErrorBox>{t('errors.userChanged', { name: user.name })}</ErrorBox>
        )}
        <FormField
          label={t('create.name')}
          error={
            nameRule && t(nameRule === 'too_big' ? 'errors.nameTooLong' : 'errors.nameRequired')
          }
          autoComplete="organization"
          {...register('name')}
        />
        {create.error && fieldRuleOf(create.error, 'name') === undefined && (
          <ErrorBox>{errorText(tCommon, create.error)}</ErrorBox>
        )}
        <SubmitButton pending={create.isPending} pendingText={t('create.submitting')}>
          {t('create.submit')}
        </SubmitButton>
      </form>

      <Link
        to="/start"
        className="text-link mt-5.5 inline-block rounded-md text-[15px]/6 font-medium underline underline-offset-4"
      >
        {t('create.back')}
      </Link>
    </div>
  );
}
