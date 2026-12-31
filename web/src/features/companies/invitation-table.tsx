import type { SentInvitation } from '@loopline/shared';
import type { MouseEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils.ts';
import { daysLeft, daysSince } from './calendar-days.ts';

export type RowActions = {
  /** Something is on its way, so no other action starts. */
  busy: boolean;
  sendingId: string | undefined;
  onResend: (invitation: SentInvitation) => void;
  onCancel: (invitation: SentInvitation, event: MouseEvent<HTMLElement>) => void;
};

type Props = {
  invitations: SentInvitation[];
  /** The heading above it. */
  titleId: string;
  now: number;
  /** Only for somebody who sees the invitations of others too. */
  showInviter: boolean;
  /** Undefined for invitations that are over. */
  actions?: RowActions;
};

/**
 * A table on a wide screen and cards on a narrow one. Both are in the page and CSS hides one,
 * also from a screen reader.
 */
export function InvitationTable({ invitations, titleId, now, showInviter, actions }: Props) {
  const { t } = useTranslation('companies');
  const cell = 'px-4 py-3 text-start align-middle';
  const heading = cn(cell, 'text-muted-foreground py-2.5 text-sm/5.5 font-medium');

  return (
    <>
      <div className="mt-3.5 hidden rounded-lg border lg:block">
        <table aria-labelledby={titleId} className="w-full text-[15px]/6">
          <thead className="bg-secondary">
            <tr>
              <th scope="col" className={cn(heading, 'rounded-ss-lg')}>
                {t('invitations.columns.email')}
              </th>
              <th scope="col" className={heading}>
                {t('invitations.columns.roleAndTeam')}
              </th>
              {showInviter && (
                <th scope="col" className={heading}>
                  {t('invitations.columns.invitedBy')}
                </th>
              )}
              <th scope="col" className={cn(heading, !actions && 'rounded-se-lg')}>
                {t('invitations.columns.status')}
              </th>
              {actions && (
                <th scope="col" className={cn(heading, 'rounded-se-lg')}>
                  <span className="sr-only">{t('invitations.columns.actions')}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {invitations.map((invitation) => (
              <tr key={invitation.id} className="border-t">
                <th
                  scope="row"
                  className={cn(
                    cell,
                    'min-w-44 font-semibold wrap-anywhere',
                    actions ? 'w-[23%]' : 'w-[30%]',
                  )}
                >
                  <bdi dir="ltr">{invitation.email}</bdi>
                </th>
                <td className={cn(cell, 'wrap-anywhere')}>
                  <RoleAndTeam invitation={invitation} />
                </td>
                {showInviter && (
                  <td className={cn(cell, 'wrap-anywhere')}>
                    <bdi>{invitation.inviterName}</bdi>
                  </td>
                )}
                <td className={cn(cell, 'whitespace-nowrap')}>
                  <StatusBadge status={invitation.status} />
                  <span className="text-muted-foreground mt-0.5 block text-sm/5.5">
                    <When invitation={invitation} now={now} />
                  </span>
                </td>
                {actions && (
                  <td className={cn(cell, 'w-px whitespace-nowrap')}>
                    <Actions invitation={invitation} actions={actions} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul aria-labelledby={titleId} className="mt-3.5 rounded-lg border lg:hidden">
        {invitations.map((invitation) => (
          <li key={invitation.id} className="p-3.5 not-first:border-t">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 font-semibold wrap-anywhere">
                <bdi dir="ltr">{invitation.email}</bdi>
              </span>
              <StatusBadge status={invitation.status} />
            </div>
            <p className="text-muted-foreground mt-1.5 text-sm/5.5 wrap-anywhere">
              <RoleAndTeam invitation={invitation} />
              <br />
              {showInviter && (
                <>
                  <Trans
                    t={t}
                    i18nKey="start.invited.from"
                    components={{ inviter: <bdi>{invitation.inviterName}</bdi> }}
                  />
                  {' · '}
                </>
              )}
              <When invitation={invitation} now={now} />
            </p>
            {actions && (
              <div className="mt-2">
                <Actions invitation={invitation} actions={actions} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function RoleAndTeam({ invitation: { role, teamName } }: { invitation: SentInvitation }) {
  const { t } = useTranslation('companies');
  return (
    <>
      {t(`invitation.roles.${role}`)}
      {teamName !== null && (
        <>
          {' · '}
          <bdi>{teamName}</bdi>
        </>
      )}
    </>
  );
}

const STATUS_CLASSES: Record<SentInvitation['status'], string> = {
  pending: 'bg-accent text-accent-strong',
  expired: 'bg-badge-yellow text-badge-yellow-foreground',
  declined: 'bg-badge-red text-badge-red-foreground',
  accepted: 'bg-badge-green text-badge-green-foreground',
  cancelled: 'bg-badge-grey text-badge-grey-foreground',
};

function StatusBadge({ status }: { status: SentInvitation['status'] }) {
  const { t } = useTranslation('companies');
  return (
    <span
      className={cn(
        'inline-block shrink-0 rounded-md px-2.5 text-sm/6.5 font-medium whitespace-nowrap',
        STATUS_CLASSES[status],
      )}
    >
      {t(`invitations.statuses.${status}`)}
    </span>
  );
}

/** Until when it can be answered, or on which day it ended. */
function When({ invitation, now }: { invitation: SentInvitation; now: number }) {
  const { t, i18n } = useTranslation('companies');
  const { status, expiresAt, endedAt } = invitation;
  if (status === 'pending')
    return <>{t('invitation.expires', { count: daysLeft(expiresAt, now) })}</>;
  if (status === 'expired')
    return <>{t('invitation.expired', { count: daysSince(expiresAt, now) })}</>;
  if (endedAt === null) return null;
  // The Arabic names of the months in Syria, with the digits of the rest of the app.
  const locale = i18n.language === 'ar' ? 'ar-SY-u-nu-latn' : 'en-GB';
  // Not `dateStyle`, which writes the Arabic month as a number.
  const format = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return <>{format.format(new Date(endedAt))}</>;
}

function Actions({ invitation, actions }: { invitation: SentInvitation; actions: RowActions }) {
  const { t } = useTranslation('companies');
  const { email, id } = invitation;
  const isSending = actions.sendingId === id;
  const classes =
    'cursor-pointer rounded-md py-1.5 text-[15px]/6 font-medium hover:underline underline-offset-4 aria-disabled:cursor-progress aria-disabled:no-underline';
  return (
    <span className="flex gap-5">
      {/* Not `disabled`: that would lose the keyboard focus. */}
      <button
        type="button"
        aria-disabled={actions.busy}
        aria-label={isSending ? undefined : t('invitations.resendTo', { email })}
        onClick={() => {
          actions.onResend(invitation);
        }}
        className={cn(classes, 'text-link')}
      >
        {t(isSending ? 'invitations.sending' : 'invitations.resend')}
      </button>
      <button
        type="button"
        aria-disabled={actions.busy}
        aria-label={t('invitations.cancelTo', { email })}
        onClick={(event) => {
          actions.onCancel(invitation, event);
        }}
        className={cn(classes, 'text-destructive')}
      >
        {t('invitations.cancel')}
      </button>
    </span>
  );
}
