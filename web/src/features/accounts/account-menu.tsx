import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { firstLetter } from '@/lib/first-letter.ts';
import { cn } from '@/lib/utils.ts';
import type { User } from './first-page.ts';
import type { useSignOut } from './use-sign-out.ts';

const ITEM_CLASSES =
  'data-highlighted:bg-accent flex h-11 cursor-pointer items-center rounded-md px-3 text-[15px] outline-none';

/** The circle at the end of the top bar, and its menu. */
export function AccountMenu(props: {
  user: User;
  signOut: ReturnType<typeof useSignOut>;
  profilePath: string;
}) {
  const { user, signOut, profilePath } = props;
  const { t, i18n } = useTranslation('accounts');
  const [open, setOpen] = useState(false);

  function send() {
    if (signOut.isSending()) return;
    signOut.mutate(user, {
      // The message is on the page, and the menu could cover it.
      onError: () => {
        setOpen(false);
      },
    });
  }

  return (
    // Not modal: the rest of the page stays usable, and the page does not lose its scroll bar.
    <DropdownMenu.Root open={open} onOpenChange={setOpen} dir={i18n.dir()} modal={false}>
      <DropdownMenu.Trigger
        aria-label={t('accountMenu.label')}
        className="bg-accent text-accent-strong flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full font-semibold"
      >
        {firstLetter(user.name)}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="bg-background z-20 w-60 max-w-[calc(100vw-1rem)] rounded-lg border p-2 shadow-lg"
        >
          <DropdownMenu.Label className="px-3 pt-2 pb-3 wrap-anywhere">
            <span className="block text-[15px]/5.5 font-semibold">{user.name}</span>
            {/* Written from left to right, at the start of the page's direction. */}
            <span className="text-muted-foreground block text-sm/[21px]">
              <bdi dir="ltr">{user.email}</bdi>
            </span>
          </DropdownMenu.Label>
          <DropdownMenu.Separator className="bg-border mb-2 h-px" />
          {/* asChild: the item is the link itself, so it also opens in a new tab. */}
          <DropdownMenu.Item asChild className={ITEM_CLASSES}>
            <Link to={profilePath}>{t('accountMenu.profile')}</Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            // Not `disabled`: that would lose the keyboard focus.
            aria-disabled={signOut.isPending}
            onSelect={(event) => {
              // Stay open and say "Signing out…" until the answer is here.
              event.preventDefault();
              send();
            }}
            className={cn(ITEM_CLASSES, 'aria-disabled:cursor-progress')}
          >
            <span aria-live="polite">
              {t(signOut.isPending ? 'accountMenu.signingOut' : 'accountMenu.signOut')}
            </span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
