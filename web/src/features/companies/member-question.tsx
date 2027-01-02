import type { Member } from '@loopline/shared';
import { Trans, useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/confirm-dialog.tsx';
import { ErrorBox } from '@/components/error-box.tsx';
import { errorText } from '@/lib/error-text.ts';
import { ConsequenceList } from './consequence-list.tsx';

/** What a CEO is asked about before it happens. The permission to invite has no question (D190). */
export type Question = { member: Member; change: 'promote' | 'demote' | 'end' };

export const hasQuestion = (change: string): change is Question['change'] =>
  change === 'promote' || change === 'demote' || change === 'end';

/** Texts of their own for yourself: nobody is "this person" to themselves. */
const kindOf = ({ member, change }: Question) =>
  change === 'demote' && member.isYou ? 'demoteYourself' : change;

export function MemberQuestion(props: {
  question: Question | undefined;
  pending: boolean;
  error: Error | null;
  onClose: () => void;
  /** When it is gone: gives the focus to something else. */
  onClosed: () => void;
  onConfirm: () => void;
}) {
  const { question, pending, error } = props;
  const { t } = useTranslation('companies');
  const { t: tCommon } = useTranslation();
  const kind = question && kindOf(question);
  return (
    <ConfirmDialog
      open={question !== undefined}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      onClosed={props.onClosed}
      title={
        kind && (
          <Trans
            t={t}
            i18nKey={`members.question.${kind}.title`}
            components={{ name: <bdi>{question.member.name}</bdi> }}
          />
        )
      }
      text={question && <Consequences question={question} />}
      error={error && <ErrorBox>{errorText(tCommon, error)}</ErrorBox>}
      back={t('members.question.back')}
      confirm={kind && t(pending ? 'members.saving' : `members.question.${kind}.confirm`)}
      confirmVariant={kind === 'promote' ? 'default' : 'destructive'}
      pending={pending}
      onConfirm={props.onConfirm}
    />
  );
}

function Consequences({ question }: { question: Question }) {
  const { t } = useTranslation('companies');
  const { role, isYou, hasInvitePermission } = question.member;
  const kind = kindOf(question);
  const isCeo = role === 'ceo';
  const ceoInvitations = t(`members.question.ceoInvitations.${isYou ? 'yours' : 'theirs'}`);

  if (kind !== 'end') {
    return (
      <>
        <p>{t(`members.question.${kind}.text`)}</p>
        {isCeo && <p className="mt-3">{ceoInvitations}</p>}
      </>
    );
  }
  return (
    <ConsequenceList
      items={[
        t('members.question.end.access'),
        t('members.question.end.account'),
        isCeo && ceoInvitations,
        // Whoever could invite may have sent one to another address of their own (D192).
        (isCeo || hasInvitePermission) && t('members.question.end.invitations'),
      ]}
      after={t('members.question.end.back')}
    />
  );
}
