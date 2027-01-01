import type { CompanyResponse, SentInvitation } from '@loopline/shared';
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/confirm-dialog.tsx';
import { ErrorBox } from '@/components/error-box.tsx';
import { LoadStatus } from '@/components/load-status.tsx';
import { SuccessBox } from '@/components/success-box.tsx';
import { Button } from '@/components/ui/button.tsx';
import { companyPath, type User } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { errorText } from '@/lib/error-text.ts';
import { InvitationTable, type RowActions } from './invitation-table.tsx';
import { UserChangedNotice } from './require-inviter.tsx';
import { useCompany, useCompanyId } from './use-company.ts';
import {
  hasCode,
  useChangeInvitation,
  useKeptSendResult,
  useSentInvitations,
} from './use-sent-invitations.ts';

/** What the last action did. */
type Result =
  | { kind: 'sent' | 'sendFailed' | 'resent' | 'resendFailed' | 'cancelled'; email: string }
  | { kind: 'changed' | 'notAllowed' }
  | { kind: 'error'; error: Error };

const isWaiting = ({ status }: SentInvitation) => status === 'pending' || status === 'expired';

const emailPart = (email: string) => <bdi dir="ltr">{email}</bdi>;

/** The invitations of the company, and what became of them (UC14). */
export function InvitationsPage() {
  const { data: user } = useCurrentUser();
  const { data: company } = useCompany(useCompanyId(), { enabled: true });
  // RequireUser and RequireInviter are around this page, so there always are both.
  return user && company ? <Invitations user={user} company={company} /> : null;
}

function Invitations({ user, company }: { user: User; company: CompanyResponse }) {
  const { t } = useTranslation(['companies', 'common']);
  const { t: tCommon } = useTranslation();
  // Whose page this is. Remembered, so it can never act for somebody else (D147).
  const [openedFor] = useState(user.id);
  const { data, error, dataUpdatedAt, isFetching, refetch } = useSentInvitations(company);
  const { resend, cancel, isChanging } = useChangeInvitation(company.id);
  const kept = useKeptSendResult(company.id);
  const [result, setResult] = useState<Result | undefined>(kept);
  const [cancelling, setCancelling] = useState<SentInvitation>();
  /** The button that opened the question. */
  const opener = useRef<HTMLElement>(null);
  const isCeo = company.role === 'ceo';

  /** Closes the question, if there is one. The focus goes to the message. */
  function finish(next: Result) {
    opener.current = null;
    setCancelling(undefined);
    setResult(next);
  }

  function sendAgain(invitation: SentInvitation) {
    if (isChanging()) return;
    const { id: invitationId, email } = invitation;
    setResult(undefined);
    resend.mutate(
      { userId: openedFor, invitationId },
      {
        onSuccess: () => {
          finish({ kind: 'resent', email });
        },
        onError: (failure) => {
          if (hasCode(failure, 'EMAIL_FAILED')) finish({ kind: 'resendFailed', email });
          else if (hasCode(failure, 'STALE_STATE', 'NOT_FOUND')) finish({ kind: 'changed' });
          // Without the permission this page is gone by now.
          else if (hasCode(failure, 'FORBIDDEN')) finish({ kind: 'notAllowed' });
          else finish({ kind: 'error', error: failure });
        },
      },
    );
  }

  function askToCancel(invitation: SentInvitation, event: MouseEvent<HTMLElement>) {
    if (isChanging()) return;
    opener.current = event.currentTarget;
    setResult(undefined);
    cancel.reset();
    setCancelling(invitation);
  }

  function sendCancel() {
    if (!cancelling || isChanging()) return;
    const { id: invitationId, email } = cancelling;
    cancel.mutate(
      { userId: openedFor, invitationId },
      {
        onSuccess: () => {
          finish({ kind: 'cancelled', email });
        },
        onError: (failure) => {
          // Any other error is in the question, which stays open.
          if (hasCode(failure, 'STALE_STATE', 'NOT_FOUND', 'FORBIDDEN')) {
            finish({ kind: 'changed' });
          }
        },
      },
    );
  }

  if (!data) {
    return <LoadStatus error={isFetching ? null : error} onRetry={() => void refetch()} />;
  }

  const isBusy = resend.isPending || cancel.isPending;
  const waiting = data.invitations.filter(isWaiting);
  const over = data.invitations.filter((one) => !isWaiting(one));
  const table = {
    // The time of the answer: the server decided at that moment what is expired.
    now: dataUpdatedAt,
    showInviter: isCeo,
  };
  const actions: RowActions = {
    busy: isBusy,
    sendingId: resend.isPending ? resend.variables.invitationId : undefined,
    onResend: sendAgain,
    onCancel: askToCancel,
  };

  return (
    <div className="mx-auto max-w-218 pt-4">
      <title>{`${t('invitations.title')} · ${t('appName', { ns: 'common' })}`}</title>
      {!result && !isBusy && <UserChangedNotice />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-9 font-semibold">{t('invitations.title')}</h1>
        <Button size="lg" asChild>
          <Link to={companyPath(company.id, '/members/invite')}>{t('invite.title')}</Link>
        </Button>
      </div>
      {!isCeo && (
        <p className="text-muted-foreground mt-1.5 leading-6.5">{t('invitations.onlyYours')}</p>
      )}

      {result && <ResultMessage result={result} />}
      <span role="status" className="sr-only">
        {resend.isPending ? t('invitations.sending') : ''}
      </span>

      {data.invitations.length === 0 && (
        <div className="border-input/70 mt-5.5 rounded-lg border border-dashed px-5 py-10 text-center">
          <p className="font-semibold">{t('invitations.empty.title')}</p>
          <p className="text-muted-foreground mt-0.5 text-[15px]/6">
            {t('invitations.empty.text')}
          </p>
        </div>
      )}
      {waiting.length > 0 && (
        <Section title={t('invitations.waiting')}>
          {(titleId) => (
            <InvitationTable {...table} invitations={waiting} titleId={titleId} actions={actions} />
          )}
        </Section>
      )}
      {over.length > 0 && (
        <Section title={t('invitations.past')}>
          {(titleId) => <InvitationTable {...table} invitations={over} titleId={titleId} />}
        </Section>
      )}

      <ConfirmDialog
        open={cancelling !== undefined}
        onOpenChange={(open) => {
          if (!open) setCancelling(undefined);
        }}
        onClosed={() => {
          opener.current?.focus();
        }}
        title={t('invitations.confirm.title')}
        text={
          cancelling && (
            <Trans
              t={t}
              i18nKey={
                cancelling.status === 'expired'
                  ? 'invitations.confirm.expired'
                  : 'invitations.confirm.pending'
              }
              components={{ email: emailPart(cancelling.email) }}
            />
          )
        }
        error={cancel.error && <ErrorBox>{errorText(tCommon, cancel.error)}</ErrorBox>}
        back={t('invitations.confirm.back')}
        confirm={t(
          cancel.isPending ? 'invitations.confirm.cancelling' : 'invitations.confirm.cancel',
        )}
        pending={cancel.isPending}
        onConfirm={sendCancel}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: (id: string) => ReactNode }) {
  const titleId = useId();
  return (
    <section className="mt-7">
      <h2 id={titleId} className="text-xl/7 font-semibold">
        {title}
      </h2>
      {children(titleId)}
    </section>
  );
}

function ResultMessage({ result }: { result: Result }) {
  const { t } = useTranslation('companies');
  const { t: tCommon } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  // The button that was pressed can be gone. The focus also tells a screen reader.
  useEffect(() => {
    box.current?.focus();
  }, []);

  const { kind } = result;
  const Box = kind === 'sent' || kind === 'resent' || kind === 'cancelled' ? SuccessBox : ErrorBox;
  return (
    <div ref={box} tabIndex={-1} className="mt-5.5 rounded-md outline-none">
      <Box>
        {kind === 'error' ? (
          errorText(tCommon, result.error)
        ) : (
          <Trans
            t={t}
            i18nKey={`invitations.result.${kind}`}
            components={{ email: 'email' in result ? emailPart(result.email) : <span /> }}
          />
        )}
      </Box>
    </div>
  );
}
