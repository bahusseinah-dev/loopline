import { zodResolver } from '@hookform/resolvers/zod';
import {
  COMPANY_ROLES,
  createInvitationRequestSchema,
  type CompanyResponse,
} from '@loopline/shared';
import { useId, useState } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import type { z } from 'zod';
import { ErrorBox } from '@/components/error-box.tsx';
import { FormField, TextAreaField } from '@/components/form-field.tsx';
import { SubmitButton } from '@/components/submit-button.tsx';
import { Button } from '@/components/ui/button.tsx';
import { companyPath, type User } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { fieldRuleOf } from '@/lib/api.ts';
import { errorText } from '@/lib/error-text.ts';
import { hasCode } from './company-change.ts';
import { UserChangedNotice } from './require-inviter.tsx';
import { useCompany, useCompanyId } from './use-company.ts';
import { useKeepSendResult, useSendInvitation } from './use-sent-invitations.ts';

// The team comes with the task that makes teams.
const formSchema = createInvitationRequestSchema.pick({ email: true, role: true, message: true });

type FormValues = z.infer<typeof formSchema>;

/** Invites one person to the company by email (UC13). */
export function InvitePage() {
  const { data: user } = useCurrentUser();
  const { data: company } = useCompany(useCompanyId(), { enabled: true });
  // RequireUser and RequireInviter are around this page, so there always are both.
  return user && company ? <InviteForm user={user} company={company} /> : null;
}

function InviteForm({ user, company }: { user: User; company: CompanyResponse }) {
  const { t } = useTranslation(['companies', 'accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  // Whose form this is. Remembered, so it can never become somebody else's (D147).
  const [openedFor] = useState(user.id);
  // Not remembered: a CEO can become an employee while this page is open.
  const isCeo = company.role === 'ceo';
  const list = companyPath(company.id, '/members/invitations');

  const invite = useSendInvitation(company.id);
  const keepResult = useKeepSendResult(company.id);
  const { register, handleSubmit, setError, formState } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: '', role: 'employee', message: '' },
  });

  function send({ role, ...values }: FormValues) {
    if (invite.isSending()) return;
    const openList = (kind: 'sent' | 'sendFailed') => {
      keepResult({ kind, email: values.email });
      // In the place of this page in the history, so Back does not open the form again.
      void navigate(list, { replace: true });
    };
    invite.mutate(
      { userId: openedFor, ...values, role: isCeo ? role : 'employee' },
      {
        onSuccess: () => {
          openList('sent');
        },
        onError: (error) => {
          // The invitation is saved, and "Resend" is in the list.
          if (hasCode(error, 'EMAIL_FAILED')) openList('sendFailed');
          else if (hasCode(error, 'ALREADY_MEMBER', 'INVITATION_PENDING')) {
            setError('email', { type: error.message }, { shouldFocus: true });
          }
          for (const field of ['message', 'email'] as const) {
            const rule = fieldRuleOf(error, field);
            if (rule !== undefined) setError(field, { type: rule }, { shouldFocus: true });
          }
        },
      },
    );
  }

  // The form keeps the broken rule and not a text, so the text follows a language switch.
  function emailError(rule: string): string {
    if (rule === 'ALREADY_MEMBER') return t('invite.alreadyMember');
    if (rule !== 'INVITATION_PENDING') return t('errors.emailInvalid', { ns: 'accounts' });
    // An employee sees only their own invitations, so this one may not be in their list.
    return t(isCeo ? 'invite.pending' : 'invite.pendingEmployee');
  }
  const emailRule = formState.errors.email?.type;
  const messageRule = formState.errors.message?.type;
  const isInField =
    hasCode(invite.error, 'ALREADY_MEMBER', 'INVITATION_PENDING', 'EMAIL_FAILED') ||
    ['email', 'message'].some((field) => fieldRuleOf(invite.error, field) !== undefined);

  return (
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${t('invite.title')} · ${t('appName', { ns: 'common' })}`}</title>
      {invite.isIdle && <UserChangedNotice />}
      <h1 className="text-[28px] leading-9 font-semibold">{t('invite.title')}</h1>
      <p className="text-muted-foreground mt-1.5 leading-6.5">
        {t('invite.intro')} {!isCeo && t('invite.asEmployee')}
      </p>

      {/* noValidate: our own messages instead of the browser's. */}
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(send)(event)}
        className="mt-5.5 flex flex-col gap-5.5"
      >
        <FormField
          label={t('invite.email')}
          error={emailRule && emailError(emailRule)}
          type="email"
          // Somebody else's email, and not one that the browser knows about this person.
          autoComplete="off"
          {...register('email')}
        />
        {isCeo && <RoleField field={register('role')} />}
        <TextAreaField
          label={
            <>
              {t('invite.message')}{' '}
              <span className="text-muted-foreground font-normal">{t('invite.optional')}</span>
            </>
          }
          hint={t('invite.messageHint')}
          error={
            messageRule &&
            t(messageRule === 'too_big' ? 'invite.messageTooLong' : 'invite.messageInvalid')
          }
          {...register('message')}
        />
        {invite.error && !isInField && <ErrorBox>{errorText(tCommon, invite.error)}</ErrorBox>}
        <div className="flex flex-wrap gap-2.5">
          <SubmitButton
            pending={invite.isPending}
            pendingText={t('invitations.sending')}
            className="w-auto"
          >
            {t('invite.submit')}
          </SubmitButton>
          <Button size="lg" variant="outline" className="border-input" asChild>
            <Link to={list}>{t('invite.cancel')}</Link>
          </Button>
        </div>
      </form>
    </div>
  );
}

function RoleField({ field }: { field: UseFormRegisterReturn }) {
  const { t } = useTranslation('companies');
  const id = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[15px] leading-6 font-medium">{t('invite.role')}</legend>
      <div className="flex flex-col gap-2.5">
        {[...COMPANY_ROLES].reverse().map((role) => (
          <label
            key={role}
            className="border-input/70 has-checked:border-primary has-checked:bg-accent flex cursor-pointer gap-3 rounded-md border px-3.5 py-3.25"
          >
            <input
              type="radio"
              value={role}
              // The name is the title alone. The label around it would add the hint to it.
              aria-labelledby={`${id}-${role}`}
              aria-describedby={`${id}-${role}-hint`}
              className="accent-primary mt-0.75 size-5 shrink-0 cursor-pointer"
              {...field}
            />
            <span className="min-w-0">
              <span id={`${id}-${role}`} className="block leading-6 font-semibold">
                {t(`invitation.roles.${role}`)}
              </span>
              <span id={`${id}-${role}-hint`} className="text-muted-foreground block text-sm/5.5">
                {t(`invite.roleHints.${role}`)}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
