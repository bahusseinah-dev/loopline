import { useId, type ComponentProps } from 'react';
import { AlertIcon } from './alert-icon.tsx';
import { Input } from './ui/input.tsx';

export type FormFieldProps = ComponentProps<typeof Input> & {
  label: string;
  /** Shown while there is no error. */
  hint?: string | undefined;
  error?: string | undefined;
};

/** A label, its field, and one line below: the error, or else the hint. */
export function FormField({
  label,
  hint,
  error,
  'aria-describedby': describedBy,
  ...inputProps
}: FormFieldProps) {
  // useId makes an id that no other field on the page has.
  const id = useId();
  const noteId = `${id}-note`;
  const hasNote = error !== undefined || hint !== undefined;
  // The note first: an error is the news, and the other text was read before.
  const describedByIds = [hasNote ? noteId : undefined, describedBy].filter(Boolean).join(' ');

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] leading-6 font-medium">
        {label}
      </label>
      {/* A screen reader reads the note together with the field. */}
      <Input
        id={id}
        aria-invalid={error !== undefined}
        aria-describedby={describedByIds || undefined}
        {...inputProps}
      />
      {error !== undefined ? (
        <p id={noteId} className="text-destructive mt-1.5 flex gap-1.5 text-sm/5.5">
          <AlertIcon className="mt-[3px]" />
          {error}
        </p>
      ) : (
        hint !== undefined && (
          <p id={noteId} className="text-muted-foreground mt-1.5 text-sm/5.5">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
