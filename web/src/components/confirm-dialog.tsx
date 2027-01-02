import { AlertDialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { Button } from './ui/button.tsx';

/**
 * Asks before something that is hard to undo. It stays open until the answer is here. Without
 * `confirm` it only says something, and has one button.
 */
export function ConfirmDialog(props: {
  open: boolean;
  /** Not called while `pending`. */
  onOpenChange: (open: boolean) => void;
  /** The button that opens it. The focus goes back there. */
  trigger?: ReactNode;
  /** Without a `trigger`: where the focus goes when it closes. */
  onClosed?: () => void;
  title: ReactNode;
  /** More than one paragraph, or a list, is fine. */
  text: ReactNode;
  error?: ReactNode;
  back: string;
  confirm?: string | undefined;
  /** Blue for something that takes nothing away. */
  confirmVariant?: 'default' | 'destructive';
  pending?: boolean;
  onConfirm?: () => void;
}) {
  const { trigger, onClosed, pending = false, confirm, confirmVariant = 'destructive' } = props;

  return (
    <AlertDialog.Root
      open={props.open}
      onOpenChange={(open) => {
        if (!pending) props.onOpenChange(open);
      }}
    >
      {trigger !== undefined && <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>}
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-20 bg-black/50" />
        {/* The outer part centers it, and scrolls when a phone is too low for it. */}
        <AlertDialog.Content
          className="fixed inset-0 z-30 flex overflow-y-auto p-4 outline-none"
          onCloseAutoFocus={(event) => {
            if (!onClosed) return;
            event.preventDefault();
            onClosed();
          }}
        >
          <div className="bg-background m-auto w-full max-w-120 rounded-lg p-6">
            <AlertDialog.Title className="text-xl/7 font-semibold">{props.title}</AlertDialog.Title>
            {/* Not its own <p>, which cannot hold a list. */}
            <AlertDialog.Description asChild>
              <div className="mt-4 leading-6.5 wrap-anywhere">{props.text}</div>
            </AlertDialog.Description>
            {props.error && <div className="mt-4">{props.error}</div>}
            <div className="mt-5.5 flex flex-wrap justify-end gap-2.5">
              {/* Radix puts the focus on this one first. */}
              <AlertDialog.Cancel asChild>
                <Button size="lg" variant="outline" className="border-input">
                  {props.back}
                </Button>
              </AlertDialog.Cancel>
              {/* Not AlertDialog.Action, which closes the window before the answer is here. */}
              {confirm !== undefined && (
                <Button
                  size="lg"
                  variant={confirmVariant}
                  aria-disabled={pending}
                  onClick={props.onConfirm}
                  className="aria-disabled:cursor-progress"
                >
                  <span aria-live="polite">{confirm}</span>
                </Button>
              )}
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
