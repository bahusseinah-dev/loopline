import type { ReceivedInvitation } from '@loopline/shared';
import { AlertDialog } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ErrorBox } from '@/components/error-box.tsx';
import { Button } from '@/components/ui/button.tsx';
import { firstPageFor, type User } from '@/features/accounts/first-page.ts';
import { forgetInvitation } from '@/features/accounts/kept-invitation.ts';
import { errorText } from '@/lib/error-text.ts';
import { firstLetter } from '@/lib/first-letter.ts';
import { daysLeft } from './days-left.ts';
import { outcomeOf, type Outcome } from './invitation-outcome.ts';
import { useAnswerInvitation } from './use-received-invitations.ts';

/** The invitation, with its two answers. The same from the link and from the choice page. */
export function InvitationCard(props: {
  invitation: ReceivedInvitation;
  user: User;
  /** Above the title. */
  notice?: ReactNode;
}) {
  const { invitation, user, notice } = props;
  const { companyName, inviterName, message, role, teamName, expiresAt } = invitation;
  const { t } = useTranslation(['companies', 'common']);
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const { accept, decline, isAnswering } = useAnswerInvitation();
  // Whose page this is. Remembered, so it can never answer for somebody else (D147).
  const [openedFor] = useState(user.id);
  const [now] = useState(() => Date.now());
  const [confirming, setConfirming] = useState(false);

  /** The message takes the place of this page, so Back does not open the invitation again. */
  function end(outcome: Outcome) {
    forgetInvitation();
    void navigate('/invitations', { replace: true, state: { outcome } });
  }

  const answer = { invitationId: invitation.id, userId: openedFor };
  const onError = (error: Error) => {
    // It changed while the page was open.
    const outcome = outcomeOf(error, openedFor);
    if (outcome) end(outcome);
  };

  function sendAccept() {
    if (isAnswering()) return;
    accept.mutate(answer, {
      onSuccess: (joined) => void navigate(firstPageFor(joined.user), { replace: true }),
      onError,
    });
  }

  function sendDecline() {
    if (isAnswering()) return;
    decline.mutate(answer, {
      onSuccess: () => {
        end({ kind: 'declined', userId: openedFor, companyName });
      },
      onError,
    });
  }

  const boxFor = (error: Error | null) =>
    error && !outcomeOf(error, openedFor) && <ErrorBox>{errorText(tCommon, error)}</ErrorBox>;

  const details: [name: string, value: ReactNode][] = [
    [t('invitation.role'), t(`invitation.roles.${role}`)],
    ...(teamName === null
      ? []
      : ([[t('invitation.team'), <bdi key="team">{teamName}</bdi>]] satisfies [
          string,
          ReactNode,
        ][])),
    [t('invitation.valid'), t('invitation.validFor', { count: daysLeft(expiresAt, now) })],
  ];

  return (
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${companyName} · ${t('appName', { ns: 'common' })}`}</title>
      {notice !== undefined && <div className="mb-5.5">{notice}</div>}
      <h1 className="text-[28px] leading-9 font-semibold wrap-anywhere">
        <Trans
          t={t}
          i18nKey="invitation.title"
          // Its own direction: an Arabic name in an English sentence, or the other way round.
          components={{ company: <bdi>{companyName}</bdi> }}
        />
      </h1>

      <div className="mt-6 rounded-lg border p-5">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="bg-accent text-accent-strong flex size-12 shrink-0 items-center justify-center rounded-full text-xl font-semibold"
          >
            {firstLetter(inviterName)}
          </span>
          <p className="min-w-0 wrap-anywhere">
            <bdi className="block font-semibold">{inviterName}</bdi>
            <span className="text-muted-foreground block text-sm/5.5">
              {t('invitation.sentBy')}
            </span>
          </p>
        </div>
        {message !== null && (
          // Plain text: React writes it as it is, and never as HTML. `auto`: a message can be in
          // another language than the page.
          <p
            dir="auto"
            className="bg-secondary mt-4.5 rounded-md px-4 py-3.5 leading-6.5 wrap-anywhere whitespace-pre-line"
          >
            {message}
          </p>
        )}
        <dl className="mt-4.5 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2.5 leading-6">
          {details.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="min-w-0 wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {accept.error && <div className="mt-5.5">{boxFor(accept.error)}</div>}

      <div className="mt-5.5 flex flex-wrap gap-2.5">
        <Button
          size="lg"
          // Not `disabled`: that would lose the keyboard focus.
          aria-disabled={accept.isPending}
          onClick={sendAccept}
          className="aria-disabled:bg-link aria-disabled:cursor-progress"
        >
          <span aria-live="polite">
            {t(accept.isPending ? 'invitation.accepting' : 'invitation.accept')}
          </span>
        </Button>

        <AlertDialog.Root
          open={confirming}
          onOpenChange={(open) => {
            // It stays while an answer is on its way.
            if (!isAnswering()) setConfirming(open);
          }}
        >
          <AlertDialog.Trigger asChild>
            <Button size="lg" variant="outline" className="border-input">
              {t('invitation.decline')}
            </Button>
          </AlertDialog.Trigger>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="fixed inset-0 z-20 bg-black/50" />
            {/* The outer part centers it, and scrolls when a phone is too low for it. */}
            <AlertDialog.Content className="fixed inset-0 z-30 flex overflow-y-auto p-4 outline-none">
              <div className="bg-background m-auto w-full max-w-120 rounded-lg p-6">
                <AlertDialog.Title className="text-xl/7 font-semibold">
                  {t('invitation.confirm.title')}
                </AlertDialog.Title>
                <AlertDialog.Description className="mt-4 leading-6.5 wrap-anywhere">
                  <Trans
                    t={t}
                    i18nKey="invitation.confirm.text"
                    components={{ company: <bdi className="font-semibold">{companyName}</bdi> }}
                  />
                </AlertDialog.Description>
                {decline.error && <div className="mt-4">{boxFor(decline.error)}</div>}
                <div className="mt-5.5 flex flex-wrap justify-end gap-2.5">
                  {/* Radix puts the focus on this one first. */}
                  <AlertDialog.Cancel asChild>
                    <Button size="lg" variant="outline" className="border-input">
                      {t('invitation.confirm.back')}
                    </Button>
                  </AlertDialog.Cancel>
                  {/* Not AlertDialog.Action, which closes the window before the answer is here. */}
                  <Button
                    size="lg"
                    variant="destructive"
                    aria-disabled={decline.isPending}
                    onClick={sendDecline}
                    className="aria-disabled:cursor-progress"
                  >
                    <span aria-live="polite">
                      {t(
                        decline.isPending
                          ? 'invitation.confirm.declining'
                          : 'invitation.confirm.decline',
                      )}
                    </span>
                  </Button>
                </div>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </div>
    </div>
  );
}
