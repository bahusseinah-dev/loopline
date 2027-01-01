import type { ReactNode } from 'react';
import { AlertIcon } from './alert-icon.tsx';

/** For an error that belongs to no field. role="alert": read aloud as soon as it appears. */
export function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="border-destructive/40 bg-destructive/5 text-destructive flex gap-2 rounded-md border px-3.75 py-3 text-[15px]/5.5"
    >
      <AlertIcon className="mt-[3px]" />
      <p className="min-w-0 wrap-anywhere">{children}</p>
    </div>
  );
}
