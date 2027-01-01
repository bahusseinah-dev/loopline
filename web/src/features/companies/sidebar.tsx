import type { CompanyResponse } from '@loopline/shared';
import { Dialog } from 'radix-ui';
import { useEffect, useState, type ElementType } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, matchPath, useLocation } from 'react-router';
import { Logo } from '@/components/logo.tsx';
import { companyPath } from '@/features/accounts/first-page.ts';

type Props = {
  companyId: string;
  /** Undefined while it is loading. */
  company: CompanyResponse | undefined;
};

// From here on there is room for the sidebar beside the page: `md` in Tailwind.
const WIDE_SCREEN_PX = 768;

// The normal dark blue outline would be hard to see on navy.
const FOCUS_CLASSES = 'rounded-md focus-visible:outline-white';

/** The logo, the name and the links. The same on a wide screen and in the menu of a phone. */
function CompanyNav({
  companyId,
  company,
  Name = 'p',
  onChoose,
}: Props & { Name?: ElementType; onChoose?: () => void }) {
  const { t } = useTranslation('companies');
  // Each new area adds its line together with the story that builds it (D135).
  const invitations = companyPath(companyId, '/members/invitations');
  const links = [
    { to: companyPath(companyId), text: t('menu.home') },
    ...(company?.canInvite ? [{ to: invitations, text: t('menu.invitations') }] : []),
    { to: companyPath(companyId, '/profile'), text: t('menu.profile') },
  ];
  const { pathname } = useLocation();
  const isOpen = (path: string) => matchPath(path, pathname) !== null;
  // The form belongs to the list, and has no link of its own.
  const isInviting = isOpen(companyPath(companyId, '/members/invite'));

  return (
    <>
      {/* To this company, and not to `/`: that one can open another company. */}
      <Link
        to={companyPath(companyId)}
        onClick={onChoose}
        className={`${FOCUS_CLASSES} mx-5.5 mt-5 self-start text-white`}
      >
        <Logo className="text-sidebar-logo" />
      </Link>
      <Name className="text-sidebar-foreground/85 mt-6.5 min-h-5 px-7.5 text-sm/5 wrap-anywhere">
        <bdi>{company?.name}</bdi>
      </Name>
      <nav className="mt-5 flex flex-col gap-1.5 px-4 pb-4">
        {links.map(({ to, text }) => (
          <Link
            key={to}
            to={to}
            // Only this address itself: the others start with the one of the first link.
            aria-current={isOpen(to) || (isInviting && to === invitations) ? 'page' : undefined}
            onClick={onChoose}
            className={`${FOCUS_CLASSES} aria-[current=page]:bg-primary flex h-11 items-center px-3.5 text-[15px] hover:bg-white/10 aria-[current=page]:font-semibold aria-[current=page]:text-white`}
          >
            {text}
          </Link>
        ))}
      </nav>
    </>
  );
}

const PANEL_CLASSES = 'bg-sidebar text-sidebar-foreground w-60 flex-col overflow-y-auto';

/** Beside the page, on a wide screen only. It stays in view when a long page is scrolled. */
export function Sidebar(props: Props) {
  return (
    <div className={`${PANEL_CLASSES} sticky top-0 hidden h-dvh shrink-0 md:flex`}>
      <CompanyNav {...props} />
    </div>
  );
}

/** In the top bar of a phone: the button that opens the sidebar over the page, and the logo. */
export function CompanyMenu(props: Props) {
  const { t } = useTranslation('companies');
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };

  // A phone that is turned can be wide enough for the real sidebar. The open menu would then stay
  // invisible and block the page.
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= WIDE_SCREEN_PX) setOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <div className="flex items-center gap-2 md:hidden">
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger
          aria-label={t('menu.open')}
          className="hover:bg-accent -ms-2 flex size-11 cursor-pointer items-center justify-center rounded-md"
        >
          <Icon path="M4 6h16M4 12h16M4 18h16" />
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-20 bg-black/50 md:hidden" />
          {/* No description: the name of the company says enough. */}
          <Dialog.Content
            aria-describedby={undefined}
            className={`${PANEL_CLASSES} fixed inset-y-0 start-0 z-30 flex max-w-[85vw] md:hidden`}
          >
            <Dialog.Close
              aria-label={t('menu.close')}
              className={`${FOCUS_CLASSES} absolute end-2 top-2.5 flex size-11 cursor-pointer items-center justify-center text-white hover:bg-white/10`}
            >
              <Icon path="M6 6l12 12M18 6L6 18" />
            </Dialog.Close>
            <CompanyNav {...props} Name={Dialog.Title} onChoose={close} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Link to={companyPath(props.companyId)} className="rounded-md">
        <Logo compact />
      </Link>
    </div>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d={path} />
    </svg>
  );
}
