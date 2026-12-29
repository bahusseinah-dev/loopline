import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils.ts';

/**
 * `action` is a button inside the frame, after the text. The frame is a box around both and not
 * padding in the input, so the two never overlap, whatever direction the text has.
 */
export function Input({
  className,
  action,
  ...props
}: ComponentProps<'input'> & { action?: ReactNode }) {
  return (
    <div
      className={cn(
        'border-input bg-background flex h-11.5 items-stretch rounded-md border',
        'has-[input:focus-visible]:outline-ring has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2',
        'has-aria-invalid:border-destructive',
      )}
    >
      <input
        className={cn('w-full min-w-0 rounded-md px-3.5 outline-none', className)}
        {...props}
      />
      {action}
    </div>
  );
}
