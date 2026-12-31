import type { ReceivedInvitation } from '@loopline/shared';
import { useId, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';
import { Chevron } from '@/components/chevron.tsx';
import { ErrorBox } from '@/components/error-box.tsx';
import { LoadStatus } from '@/components/load-status.tsx';
import { Button } from '@/components/ui/button.tsx';
import { firstPageFor, type User } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { errorText } from '@/lib/error-text.ts';
import { cn } from '@/lib/utils.ts';
import { daysLeft } from './days-left.ts';
import { useReceivedInvitations } from './use-received-invitations.ts';

const CHOICE_CLASSES =
  'flex w-full cursor-pointer items-center justify-between gap-4 rounded-lg p-5 text-start';

function ChoiceText({ title, hint }: { title: ReactNode; hint: ReactNode }) {
  return (
    <span className="min-w-0 wrap-anywhere">
      <span className="block text-lg/7 font-semibold">{title}</span>
      <span className="text-muted-foreground mt-0.5 block text-[15px]/6">{hint}</span>
    </span>
  );
}

/** The choice of somebody without a company (UC08). */
export function StartPage() {
  const { data: user } = useCurrentUser();
  // RequireUser is around this page, so there always is one.
  if (!user) return null;
  if (user.companyId !== null) return <Navigate to={firstPageFor(user)} replace />;
  return <Choice user={user} />;
}

function Choice({ user }: { user: User }) {
  const { t } = useTranslation(['companies', 'accounts', 'common']);
  const { t: tCommon } = useTranslation();
  const { data, error, isFetching, refetch } = useReceivedInvitations(user.id);

  // Wait for it: "Create a company" alone would mislead somebody who is invited (D34).
  if (!data && isFetching) return <LoadStatus error={null} onRetry={() => undefined} />;
  const waiting = data?.invitations ?? [];
  const title =
    waiting.length > 0 ? t('start.invited.title', { count: waiting.length }) : t('start.title');

  return (
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${title} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{title}</h1>

      {/* Creating a company still works, so the page stays. */}
      {!data && error && (
        <div className="mt-6 flex flex-col items-start gap-4">
          <ErrorBox>{errorText(tCommon, error)}</ErrorBox>
          <Button variant="outline" onClick={() => void refetch()}>
            {t('code.tryAgain', { ns: 'accounts' })}
          </Button>
        </div>
      )}

      {waiting.length > 0 ? (
        <>
          <ul className="mt-6 flex flex-col gap-3.5">
            {waiting.map((invitation) => (
              <li key={invitation.id}>
                <WaitingLink invitation={invitation} />
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-5.5 text-[15px]/6">{t('start.invited.orNew')}</p>
          <div className="mt-5.5">
            <CreateLink className="border-input/70" />
          </div>
        </>
      ) : (
        <div className="mt-6 flex flex-col gap-3.5">
          <CreateLink className="border-primary" chevron />
          <HowToJoin email={user.email} />
        </div>
      )}
    </div>
  );
}

function CreateLink({ className, chevron = false }: { className: string; chevron?: boolean }) {
  const { t } = useTranslation('companies');
  return (
    <Link to="/companies/new" className={cn(CHOICE_CLASSES, 'border', className)}>
      <ChoiceText title={t('start.create.title')} hint={t('start.create.hint')} />
      {chevron && <Chevron to="forward" />}
    </Link>
  );
}

function WaitingLink({ invitation }: { invitation: ReceivedInvitation }) {
  const { t } = useTranslation('companies');
  const [now] = useState(() => Date.now());
  return (
    <Link
      to={`/invitations/${invitation.id}`}
      className={cn(CHOICE_CLASSES, 'border-primary bg-accent border')}
    >
      <ChoiceText
        title={<bdi>{invitation.companyName}</bdi>}
        hint={
          <>
            <Trans
              t={t}
              i18nKey="start.invited.from"
              components={{ inviter: <bdi>{invitation.inviterName}</bdi> }}
            />
            {' · '}
            {t('start.invited.expires', { count: daysLeft(invitation.expiresAt, now) })}
          </>
        }
      />
      <span className="text-link shrink-0 font-semibold">{t('start.invited.view')}</span>
    </Link>
  );
}

/** Only an explanation, for somebody whose invitation is not here. */
function HowToJoin({ email }: { email: string }) {
  const { t } = useTranslation('companies');
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="border-input/70 rounded-lg border">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen(!open);
        }}
        className={CHOICE_CLASSES}
      >
        <ChoiceText title={t('start.invitation.title')} hint={t('start.invitation.hint')} />
        <Chevron to={open ? 'up' : 'down'} />
      </button>
      <div id={panelId} hidden={!open} className="px-5 pb-5 text-[15px]/6.5">
        <div className="flex flex-col gap-2 border-t pt-4">
          <p>{t('start.invitation.how')}</p>
          <p className="wrap-anywhere">
            <Trans
              t={t}
              i18nKey="start.invitation.email"
              components={{
                email: (
                  <bdi dir="ltr" className="font-semibold">
                    {email}
                  </bdi>
                ),
              }}
            />
          </p>
        </div>
      </div>
    </div>
  );
}
