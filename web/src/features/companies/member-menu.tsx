import type { Member } from '@loopline/shared';
import { DropdownMenu } from 'radix-ui';
import { Fragment, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils.ts';
import type { MemberChange } from './use-members.ts';

/** Leaving is no change of a member: it has a request of its own (UC12). */
export type MemberChoice = MemberChange | 'leave';

/** What a CEO can do with one member. Each action comes with the story that builds it. */
export type MemberActions = {
  /** While a change is on its way. */
  busy: boolean;
  /** `opener` is the "…" of the member, where the focus belongs afterwards. */
  onChoose: (member: Member, change: MemberChoice, opener: HTMLElement | null) => void;
};

/** In the order of the drawing. A CEO can always invite, so they have no permission (D162). */
function choicesOf({ role, hasInvitePermission, isYou }: Member): MemberChoice[] {
  if (isYou) return ['demote', 'leave'];
  if (role === 'ceo') return ['demote', 'end'];
  return [hasInvitePermission ? 'stop-inviting' : 'allow-inviting', 'promote', 'end'];
}

const isEnd = (choice: MemberChoice) => choice === 'end' || choice === 'leave';

/** The "…" of one member. Radix gives the focus back to it when the menu closes. */
export function MemberMenu({ member, actions }: { member: Member; actions: MemberActions }) {
  const { t, i18n } = useTranslation('companies');
  const { busy, onChoose } = actions;
  const opener = useRef<HTMLButtonElement>(null);
  return (
    // Not modal: the rest of the page stays usable, and the page does not lose its scroll bar.
    <DropdownMenu.Root dir={i18n.dir()} modal={false}>
      <DropdownMenu.Trigger
        ref={opener}
        aria-label={t('members.actions.open', { name: member.name })}
        className="hover:bg-accent data-[state=open]:bg-accent flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md"
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="currentColor">
          <circle cx="2" cy="8" r="1.5" />
          <circle cx="8" cy="8" r="1.5" />
          <circle cx="14" cy="8" r="1.5" />
        </svg>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="bg-background z-20 min-w-60 rounded-lg border p-2 shadow-lg"
        >
          {choicesOf(member).map((change) => (
            <Fragment key={change}>
              {isEnd(change) && <DropdownMenu.Separator className="mx-1 my-1 border-t" />}
              <DropdownMenu.Item
                // Not `disabled`: that would lose the keyboard focus.
                aria-disabled={busy}
                onSelect={(event) => {
                  if (busy) event.preventDefault();
                  else onChoose(member, change, opener.current);
                }}
                className={cn(
                  'data-highlighted:bg-accent flex h-11 cursor-pointer items-center rounded-md px-3 text-[15px] outline-none aria-disabled:cursor-progress aria-disabled:opacity-60',
                  isEnd(change) && 'text-destructive',
                )}
              >
                {t(`members.actions.${change}`)}
              </DropdownMenu.Item>
            </Fragment>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
