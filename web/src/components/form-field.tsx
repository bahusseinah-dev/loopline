import { useId, type ComponentProps, type ReactNode } from 'react';
import { AlertIcon } from './alert-icon.tsx';
import { Input } from './ui/input.tsx';

type LabelProps = {
  label: ReactNode;
  /** Shown while there is no error. */
  hint?: string | undefined;
  error?: string | undefined;
};

type FieldAttributes = {
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
};

/** A label, its field, and one line below: the error, or else the hint. */
function LabelledField({
  label,
  hint,
  error,
  describedBy,
  children,
}: LabelProps & {
  describedBy: string | undefined;
  children: (attributes: FieldAttributes) => ReactNode;
}) {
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
      {children({
        id,
        'aria-invalid': error !== undefined,
        'aria-describedby': describedByIds || undefined,
      })}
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

export type FormFieldProps = ComponentProps<typeof Input> & LabelProps;

export function FormField(props: FormFieldProps) {
  const { label, hint, error, 'aria-describedby': describedBy, ...inputProps } = props;
  return (
    <LabelledField label={label} hint={hint} error={error} describedBy={describedBy}>
      {(attributes) => <Input {...attributes} {...inputProps} />}
    </LabelledField>
  );
}

/** For a text of several lines. */
export function TextAreaField(props: ComponentProps<'textarea'> & LabelProps) {
  const { label, hint, error, 'aria-describedby': describedBy, ...areaProps } = props;
  return (
    <LabelledField label={label} hint={hint} error={error} describedBy={describedBy}>
      {(attributes) => (
        <textarea
          rows={3}
          // Each line in the direction of its own language. Not dir="auto": an empty field would then
          // start on the left of an Arabic page.
          className="border-input bg-background aria-invalid:border-destructive block min-h-25 w-full [unicode-bidi:plaintext] resize-y rounded-md border px-3.5 py-2.5 leading-6.5"
          {...attributes}
          {...areaProps}
        />
      )}
    </LabelledField>
  );
}
