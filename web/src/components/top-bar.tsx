import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils.ts';
import { LanguageSwitch } from './language-switch.tsx';
import { Logo } from './logo.tsx';

/** `start` takes the place of the logo. `children` come after the language button. */
export function TopBar(props: { className?: string; start?: ReactNode; children?: ReactNode }) {
  const { className, start, children } = props;

  return (
    <div className={cn('flex h-16 items-center gap-2', className)}>
      {start ?? (
        <Link to="/" className="rounded-md">
          <Logo />
        </Link>
      )}
      <div className="ms-auto flex items-center gap-2">
        <LanguageSwitch />
        {children}
      </div>
    </div>
  );
}
