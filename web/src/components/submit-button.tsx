import type { ReactNode } from 'react';
import { cn } from '@/lib/utils.ts';
import { Button } from './ui/button.tsx';

/** While `pending`, it shows `pendingText` and a click or Enter does nothing. */
export function SubmitButton(props: {
  pending: boolean;
  pendingText: string;
  children: ReactNode;
  className?: string;
}) {
  const { pending, pendingText, children, className } = props;

  return (
    <>
      {/* aria-disabled and not disabled: a disabled button loses the keyboard focus. */}
      <Button
        type="submit"
        size="lg"
        aria-disabled={pending}
        onClick={(event) => {
          // Enter in a field also arrives here, as a click on this button.
          if (pending) event.preventDefault();
        }}
        className={cn('aria-disabled:bg-link w-full aria-disabled:cursor-progress', className)}
      >
        {pending ? pendingText : children}
      </Button>
      <span role="status" className="sr-only">
        {pending ? pendingText : ''}
      </span>
    </>
  );
}
