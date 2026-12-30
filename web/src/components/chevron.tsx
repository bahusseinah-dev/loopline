import { cn } from '@/lib/utils.ts';

const PATHS = {
  /** To where reading goes: the other way on an Arabic page. */
  forward: { path: 'M9 5l7 7-7 7', className: 'rtl:-scale-x-100' },
  down: { path: 'M5 9l7 7 7-7', className: '' },
  up: { path: 'M5 15l7-7 7 7', className: '' },
};

export function Chevron({ to }: { to: keyof typeof PATHS }) {
  const { path, className } = PATHS[to];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={cn('text-link size-5 shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}
