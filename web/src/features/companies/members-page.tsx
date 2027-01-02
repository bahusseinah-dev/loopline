import type { CompanyResponse, Member } from '@loopline/shared';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ErrorBox } from '@/components/error-box.tsx';
import { LoadStatus } from '@/components/load-status.tsx';
import { SuccessBox } from '@/components/success-box.tsx';
import type { User } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { errorText } from '@/lib/error-text.ts';
import { hasCode } from './company-change.ts';
import { LastCeoDialog } from './last-ceo-dialog.tsx';
import { LeaveCompany } from './leave-company.tsx';
import type { MemberChoice } from './member-menu.tsx';
import { hasQuestion, MemberQuestion, type Question } from './member-question.tsx';
import { FormerMemberTable, MemberTable } from './member-table.tsx';
import { MembersFrame } from './members-frame.tsx';
import { UserChangedNotice } from './require-inviter.tsx';
import { useCompany, useCompanyId } from './use-company.ts';
import { useChangeMember, useMembers, type MemberChange } from './use-members.ts';

/** What the last change did. */
type Result =
  | {
      kind: 'allowed' | 'stopped' | 'alreadyAllowed' | 'promoted' | 'demoted' | 'ended';
      name: string;
    }
  | { kind: 'changed' | 'notCeo' | 'demotedYourself' }
  | { kind: 'error'; error: Error };

const DONE: Result['kind'][] = [
  'allowed',
  'stopped',
  'promoted',
  'demoted',
  'demotedYourself',
  'ended',
];
const isDone = ({ kind }: Result) => DONE.includes(kind);

function doneText({ name, isYou }: Member, change: MemberChange): Result {
  switch (change) {
    case 'allow-inviting':
      return { kind: 'allowed', name };
    case 'stop-inviting':
      return { kind: 'stopped', name };
    case 'promote':
      return { kind: 'promoted', name };
    case 'demote':
      return isYou ? { kind: 'demotedYourself' } : { kind: 'demoted', name };
    case 'end':
      return { kind: 'ended', name };
  }
}

/** Everybody who is or was in the company, for every member (UC11). */
export function MembersPage() {
  const { data: user } = useCurrentUser();
  const { data: company } = useCompany(useCompanyId(), { enabled: true });
  // RequireUser and RequireCompany are around this page, so there always are both.
  return user && company ? <Members user={user} company={company} /> : null;
}

function Members({ user, company }: { user: User; company: CompanyResponse }) {
  const { t } = useTranslation(['companies', 'common']);
  const { data, error, isFetching, refetch } = useMembers(company.id);
  // Whose page this is. Remembered, so it can never act for somebody else (D147).
  const [openedFor] = useState(user.id);
  const { mutate, reset, isPending, error: failed, isChanging } = useChangeMember(company.id);
  const [result, setResult] = useState<Result>();
  const [question, setQuestion] = useState<Question>();
  const [isLastCeo, setIsLastCeo] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  /** The "…" that the last change came from. */
  const opener = useRef<HTMLElement>(null);
  const message = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const formerId = useId();

  function choose(member: Member, change: MemberChoice, button: HTMLElement | null) {
    if (isChanging()) return;
    opener.current = button;
    setResult(undefined);
    if (change === 'leave') {
      setIsLeaving(true);
      return;
    }
    if (!hasQuestion(change)) {
      send(member, change);
      return;
    }
    reset();
    setQuestion({ member, change });
  }

  function send(member: Member, change: MemberChange) {
    if (isChanging()) return;
    const finish = (next: Result) => {
      setQuestion(undefined);
      setResult(next);
    };
    mutate(
      { userId: openedFor, membershipId: member.id, change },
      {
        onSuccess: () => {
          finish(doneText(member, change));
        },
        onError: (failure) => {
          if (hasCode(failure, 'ALREADY_GRANTED')) {
            finish({ kind: 'alreadyAllowed', name: member.name });
          } else if (hasCode(failure, 'STALE_STATE', 'NOT_FOUND')) finish({ kind: 'changed' });
          else if (hasCode(failure, 'FORBIDDEN')) finish({ kind: 'notCeo' });
          else if (hasCode(failure, 'LAST_CEO')) {
            setQuestion(undefined);
            setIsLastCeo(true);
          }
          // Any other error of a question is in the question, which stays open.
          else if (!hasQuestion(change)) finish({ kind: 'error', error: failure });
        },
      },
    );
  }

  /** After a window. The "…" can be gone: the person left, or you are no CEO any more. */
  function giveFocusBack() {
    const isThere = opener.current?.isConnected === true;
    (isThere ? opener.current : message.current)?.focus({ preventScroll: true });
  }

  return (
    <MembersFrame company={company} notice={!result && !isPending && <UserChangedNotice />}>
      {!company.canInvite && (
        <p className="text-muted-foreground mt-1.5 leading-6.5 wrap-anywhere">
          <Trans
            t={t}
            i18nKey="members.everyone"
            components={{ company: <bdi>{company.name}</bdi> }}
          />
        </p>
      )}
      {data ? (
        <div className="mt-5.5">
          <title>{`${t('members.title')} · ${t('appName', { ns: 'common' })}`}</title>
          {/* The title of the page is above. This one names the table for a screen reader. */}
          <h2 id={titleId} className="sr-only">
            {t('members.title')}
          </h2>
          {/* Always here: a screen reader reads only what changes inside it. */}
          <div role="status">
            {isPending && <span className="sr-only">{t('members.saving')}</span>}
            {result && isDone(result) && <ResultMessage ref={message} result={result} />}
          </div>
          {/* Not inside it: an error is an alert already, and would be read twice. */}
          {result && !isDone(result) && <ResultMessage ref={message} result={result} />}
          <MemberTable
            members={data.active}
            titleId={titleId}
            actions={company.role === 'ceo' ? { busy: isPending, onChoose: choose } : undefined}
          />
          {data.former.length > 0 && (
            <section className="mt-6.5">
              <h2 id={formerId} className="mb-4.5 text-xl/7 font-semibold">
                {t('members.former')}
              </h2>
              <FormerMemberTable members={data.former} titleId={formerId} />
            </section>
          )}
        </div>
      ) : (
        <div className="mt-5.5">
          <LoadStatus error={isFetching ? null : error} onRetry={() => void refetch()} />
        </div>
      )}
      <MemberQuestion
        question={question}
        pending={isPending}
        error={failed}
        onClose={() => {
          setQuestion(undefined);
        }}
        onClosed={giveFocusBack}
        onConfirm={() => {
          if (question) send(question.member, question.change);
        }}
      />
      <LastCeoDialog
        open={isLastCeo}
        onClose={() => {
          setIsLastCeo(false);
        }}
        onClosed={giveFocusBack}
      />
      <LeaveCompany
        company={company}
        open={isLeaving}
        onOpenChange={setIsLeaving}
        onClosed={giveFocusBack}
      />
    </MembersFrame>
  );
}

function ResultMessage({ result, ref }: { result: Result; ref: RefObject<HTMLDivElement | null> }) {
  const { t } = useTranslation('companies');
  const { t: tCommon } = useTranslation();
  // The focus is on the "…" of a row, which can be far below. It stays there, but when the row has
  // no "…" any more, the focus would be lost.
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
    if (document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  }, [ref]);

  const { kind } = result;
  const Box = isDone(result) ? SuccessBox : ErrorBox;
  return (
    <div ref={ref} tabIndex={-1} className="mb-4.5 scroll-my-4 rounded-md outline-none">
      <Box>
        {kind === 'error' ? (
          errorText(tCommon, result.error)
        ) : (
          <Trans
            t={t}
            i18nKey={`members.result.${kind}`}
            components={{ name: 'name' in result ? <bdi>{result.name}</bdi> : <span /> }}
          />
        )}
      </Box>
    </div>
  );
}
