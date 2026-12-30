import { SPECIALTIES } from '@loopline/shared';
import { useId, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertIcon } from '@/components/alert-icon.tsx';
import {
  fullStackState,
  NO_CODE,
  toggleChoice,
  toggleFullStack,
  type Choice,
} from './profile-choices.ts';

/** The checkboxes of the profile page. */
export function SpecialtiesField(props: {
  value: Choice[];
  onChange: (value: Choice[]) => void;
  error: string | undefined;
  /** The first checkbox, which gets the focus when nothing is chosen. */
  firstRef: Ref<HTMLInputElement>;
}) {
  const { value, onChange, error, firstRef } = props;
  const { t } = useTranslation('accounts');
  const errorId = useId();
  const fullStack = fullStackState(value);

  const card = (name: 'fullStack' | Choice) => ({
    title: t(`profile.choices.${name}.title`),
    hint: t(`profile.choices.${name}.hint`),
    errorId: error === undefined ? undefined : errorId,
  });
  const choiceCard = (choice: Choice) => ({
    ...card(choice),
    checked: value.includes(choice),
    onToggle: () => {
      onChange(toggleChoice(value, choice));
    },
  });

  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[15px] leading-6 font-medium">
        {t('profile.specialties')}
      </legend>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <CheckboxCard
          {...card('fullStack')}
          wide
          ref={firstRef}
          checked={fullStack === 'all'}
          partly={fullStack === 'some'}
          onToggle={() => {
            onChange(toggleFullStack(value));
          }}
        />
        {SPECIALTIES.map((specialty) => (
          <CheckboxCard key={specialty} {...choiceCard(specialty)} />
        ))}
        <CheckboxCard {...choiceCard(NO_CODE)} wide />
      </div>
      {error !== undefined && (
        <p id={errorId} className="text-destructive mt-2.5 flex gap-1.5 text-sm/5.5">
          <AlertIcon className="mt-[3px]" />
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** A normal checkbox with a title and a hint. A click anywhere on the card counts. */
function CheckboxCard(props: {
  title: string;
  hint: string;
  checked: boolean;
  /** The third state of a checkbox: only a part of what it stands for is ticked. */
  partly?: boolean;
  onToggle: () => void;
  errorId: string | undefined;
  /** As wide as two cards. On a phone every card is. */
  wide?: boolean;
  ref?: Ref<HTMLInputElement>;
}) {
  const { title, hint, checked, partly = false, onToggle, errorId, wide = false, ref } = props;
  const id = useId();

  return (
    <label
      className={`border-input/70 has-checked:border-primary has-checked:bg-accent flex cursor-pointer gap-3 rounded-md border px-3.5 py-3.25 ${wide ? 'sm:col-span-2' : ''}`}
    >
      <input
        // HTML has no attribute for the third state, only this property.
        ref={(input) => {
          if (input) input.indeterminate = partly;
          if (typeof ref === 'function') ref(input);
          else if (ref) ref.current = input;
        }}
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        // The name is the title alone. The label around it would add the hint to it.
        aria-labelledby={`${id}-title`}
        aria-describedby={[errorId, `${id}-hint`].filter(Boolean).join(' ')}
        aria-invalid={errorId !== undefined}
        className="accent-primary mt-0.75 size-5 shrink-0 cursor-pointer"
      />
      <span className="min-w-0">
        <span id={`${id}-title`} className="block leading-6 font-semibold">
          {title}
        </span>
        <span id={`${id}-hint`} className="text-muted-foreground block text-sm/5.5">
          {hint}
        </span>
      </span>
    </label>
  );
}
