import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormField, type FormFieldProps } from './form-field.tsx';

export function PasswordField(props: Omit<FormFieldProps, 'type' | 'action' | 'dir'>) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);

  return (
    <FormField
      {...props}
      type={shown ? 'text' : 'password'}
      // The text decides the direction. Otherwise 'abc!' would look like '!abc' on an Arabic page.
      dir={shown ? 'auto' : undefined}
      action={
        <button
          type="button"
          aria-label={t(shown ? 'password.hideLabel' : 'password.showLabel')}
          onClick={() => {
            setShown(!shown);
          }}
          className="text-link shrink-0 rounded-md px-3.5 text-sm font-medium"
        >
          {t(shown ? 'password.hide' : 'password.show')}
        </button>
      }
    />
  );
}
