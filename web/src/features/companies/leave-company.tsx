import type { CompanyResponse } from '@loopline/shared';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ConfirmDialog } from '@/components/confirm-dialog.tsx';
import { ErrorBox } from '@/components/error-box.tsx';
import { companyPath } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { errorText } from '@/lib/error-text.ts';
import { hasCode } from './company-change.ts';
import { ConsequenceList } from './consequence-list.tsx';
import { LastCeoDialog } from './last-ceo-dialog.tsx';
import { useLeaveCompany } from './use-leave-company.ts';

/** The question before leaving, and the window for the only CEO (UC12). */
export function LeaveCompany(props: {
  company: CompanyResponse;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the focus goes when a window closes. */
  onClosed: () => void;
  /** On another page than the list of members: the only CEO can go there. */
  linkToMembers?: boolean;
}) {
  const { company, open, onOpenChange, onClosed, linkToMembers = false } = props;
  const { t } = useTranslation('companies');
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const { data: user } = useCurrentUser();
  // Whose page this is. Remembered, so it can never act for somebody else (D147).
  const [openedFor] = useState(user?.id);
  const { mutate, reset, isPending, error, isChanging } = useLeaveCompany(company);
  const [isLastCeo, setIsLastCeo] = useState(false);

  function send() {
    if (openedFor === undefined || isChanging()) return;
    mutate(
      { userId: openedFor },
      {
        onError: (failure) => {
          if (!hasCode(failure, 'LAST_CEO')) return;
          onOpenChange(false);
          setIsLastCeo(true);
        },
      },
    );
  }

  return (
    <>
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          // An old error must not be there when it opens again.
          if (!next) reset();
          onOpenChange(next);
        }}
        onClosed={onClosed}
        title={
          <Trans
            t={t}
            i18nKey="leave.question.title"
            components={{ company: <bdi>{company.name}</bdi> }}
          />
        }
        text={
          <ConsequenceList
            items={[
              t('leave.question.access'),
              t('leave.question.account'),
              company.role === 'ceo' && t('members.question.ceoInvitations.yours'),
            ]}
            after={t('leave.question.back')}
          />
        }
        error={error && <ErrorBox>{errorText(tCommon, error)}</ErrorBox>}
        back={t('members.question.back')}
        confirm={t(isPending ? 'members.saving' : 'leave.title')}
        pending={isPending}
        onConfirm={send}
      />
      <LastCeoDialog
        open={isLastCeo}
        onClose={() => {
          setIsLastCeo(false);
        }}
        onClosed={onClosed}
        onGoToMembers={
          linkToMembers ? () => void navigate(companyPath(company.id, '/members')) : undefined
        }
      />
    </>
  );
}
