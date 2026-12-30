import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils.ts';

/**
 * `className` is for the loop, which needs another colour on navy. With `compact`, the narrowest
 * phones show the loop alone, and only a screen reader still has the name.
 */
export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  const { t } = useTranslation();

  return (
    // A logo is a picture: the loop stays before the name on an Arabic page too.
    <span dir="ltr" className="flex items-center gap-2.5 text-xl font-semibold">
      <svg
        aria-hidden="true"
        viewBox="0 0 34 28"
        className={cn('text-primary h-7.5 w-9', className)}
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      >
        <path d="M2 25 C10 25 18 25 23 19.5 C28 14 25 4 17 4 C9 4 6 14 11 19.5 C16 25 24 25 32 25" />
      </svg>
      <span className={cn(compact === true && 'max-[359px]:sr-only')}>{t('appName')}</span>
    </span>
  );
}
