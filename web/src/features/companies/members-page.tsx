import type { CompanyResponse, Member } from '@loopline/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ErrorBox } from '@/components/error-box.tsx';
import { LoadStatus } from '@/components/load-status.tsx';
import { SuccessBox } from '@/components/success-box.tsx';
import type { User } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { errorText } from '@/lib/error-text.ts';
import { hasCode } from './company-change.ts';
import { FormerMemberTable, MemberTable } from './member-table.tsx';
import { MembersFrame } from './members-frame.tsx';
import { UserChangedNotice } from './require-inviter.tsx';
import { useCompany, useCompanyId } from './use-company.ts';
import { useChangeInvitePermission, useMembers } from './use-members.ts';

/** What the last change did. */
type Result =
  | { kind: 'allowed' | 'stopped' | 'alreadyAllowed'; name: string }
  | { kind: 'changed' | 'notCeo' }
  | { kind: 'error'; error: Error };

const isDone = ({ kind }: Result) => kind === 'allowed' || kind === 'stopped';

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
  const permission = useChangeInvitePermission(company.id);
  const [result, setResult] = useState<Result>();
  const titleId = useId();
  const formerId = useId();

  function setInvitePermission({ id: membershipId, name }: Member, allow: boolean) {
    if (permission.isChanging()) return;
    setResult(undefined);
    permission.mutate(
      { userId: openedFor, membershipId, allow },
      {
        onSuccess: () => {
          setResult({ kind: allow ? 'allowed' : 'stopped', name });
        },
        onError: (failure) => {
          if (hasCode(failure, 'ALREADY_GRANTED')) setResult({ kind: 'alreadyAllowed', name });
          else if (hasCode(failure, 'STALE_STATE', 'NOT_FOUND')) setResult({ kind: 'changed' });
          else if (hasCode(failure, 'FORBIDDEN')) setResult({ kind: 'notCeo' });
          else setResult({ kind: 'error', error: failure });
        },
      },
    );
  }

  return (
    <MembersFrame
      company={company}
      notice={!result && !permission.isPending && <UserChangedNotice />}
    >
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
            {permission.isPending && <span className="sr-only">{t('members.saving')}</span>}
            {result && isDone(result) && <ResultMessage result={result} />}
          </div>
          {/* Not inside it: an error is an alert already, and would be read twice. */}
          {result && !isDone(result) && <ResultMessage result={result} />}
          <MemberTable
            members={data.active}
            titleId={titleId}
            actions={
              company.role === 'ceo'
                ? { busy: permission.isPending, onInvitePermission: setInvitePermission }
                : undefined
            }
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
    </MembersFrame>
  );
}

function ResultMessage({ result }: { result: Result }) {
  const { t } = useTranslation('companies');
  const { t: tCommon } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  // The focus is on the "…" of a row, which can be far below. It stays there, but when the row has
  // no "…" any more, the focus would be lost.
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, []);

  const { kind } = result;
  const Box = isDone(result) ? SuccessBox : ErrorBox;
  return (
    <div ref={box} tabIndex={-1} className="mb-4.5 scroll-my-4 rounded-md outline-none">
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
