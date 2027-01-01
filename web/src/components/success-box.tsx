import type { ReactNode } from 'react';

/** For something that worked. Whoever shows it moves the focus here or puts it in a
 * role="status", so it is read aloud. */
export function SuccessBox({ children }: { children: ReactNode }) {
  return (
    <div className="border-success-border bg-success text-success-foreground flex gap-2 rounded-md border px-3.75 py-3 text-[15px]/5.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="mt-[3px] size-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 8.5L6.5 12L13 4.5" />
      </svg>
      <p className="min-w-0 wrap-anywhere">{children}</p>
    </div>
  );
}
