import { cn } from '@/lib/utils.ts';

/** Always next to a text that says the same, so a screen reader skips it. */
export function AlertIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={cn('size-4 shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <circle cx="8" cy="8" r="7" />
      <path d="M8 4.5V8.5M8 11.25V11.3" />
    </svg>
  );
}
