import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/lib/utils.ts';
import { LanguageSwitch } from './language-switch.tsx';
import { Logo } from './logo.tsx';

/**
 * The page under it needs an element with id="main", for the skip link. `children` come after the
 * language button.
 */
export function TopBar({ className, children }: { className?: string; children?: ReactNode }) {
  const { t } = useTranslation();

  return (
    <>
      {/* Hidden until it gets keyboard focus: lets keyboard users jump over the top bar. */}
      <a
        href="#main"
        className="bg-background sr-only rounded-md focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:z-10 focus:px-4 focus:py-2"
      >
        {t('skipToContent')}
      </a>
      <div className={cn('flex h-16 items-center justify-between', className)}>
        <Link to="/" className="rounded-md">
          <Logo />
        </Link>
        <div className="flex items-center gap-2">
          <LanguageSwitch />
          {children}
        </div>
      </div>
    </>
  );
}
