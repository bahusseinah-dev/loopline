import type { Member } from '@loopline/shared';
import { DropdownMenu } from 'radix-ui';
import { useTranslation } from 'react-i18next';

/** What a CEO can do with one member. Each action comes with the story that builds it. */
export type MemberActions = {
  /** While a change is on its way. */
  busy: boolean;
  onInvitePermission: (member: Member, allow: boolean) => void;
};

/** A CEO can always invite, so there is nothing to give them or to take away (D162). */
export const hasActions = ({ role }: Member) => role === 'employee';

/** The "…" of one member. Radix gives the focus back to it when the menu closes. */
export function MemberMenu({ member, actions }: { member: Member; actions: MemberActions }) {
  const { t, i18n } = useTranslation('companies');
  const { busy, onInvitePermission } = actions;
  return (
    // Not modal: the rest of the page stays usable, and the page does not lose its scroll bar.
    <DropdownMenu.Root dir={i18n.dir()} modal={false}>
      <DropdownMenu.Trigger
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
          <DropdownMenu.Item
            // Not `disabled`: that would lose the keyboard focus.
            aria-disabled={busy}
            onSelect={(event) => {
              if (busy) event.preventDefault();
              else onInvitePermission(member, !member.hasInvitePermission);
            }}
            className="data-highlighted:bg-accent flex h-11 cursor-pointer items-center rounded-md px-3 text-[15px] outline-none aria-disabled:cursor-progress aria-disabled:opacity-60"
          >
            {t(member.hasInvitePermission ? 'members.actions.stop' : 'members.actions.allow')}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
