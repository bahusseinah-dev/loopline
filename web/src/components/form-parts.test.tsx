import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from '@/i18n/index.ts';
import { FormField } from './form-field.tsx';
import { PasswordField } from './password-field.tsx';
import { SubmitButton } from './submit-button.tsx';

const show = (children: ReactNode) =>
  render(<I18nextProvider i18n={createI18n()}>{children}</I18nextProvider>);

/** What a screen reader reads after the name of the field. */
function descriptionOf(field: HTMLElement): string | null | undefined {
  return document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent;
}

describe('FormField', () => {
  it('links the label and the hint to the field', () => {
    show(<FormField label="Name" hint="Any name" />);
    const field = screen.getByLabelText('Name');
    expect(descriptionOf(field)).toBe('Any name');
    expect(field.getAttribute('aria-invalid')).toBe('false');
  });

  it('shows the error in place of the hint', () => {
    show(<FormField label="Name" hint="Any name" error="Enter your name." />);
    const field = screen.getByLabelText('Name');
    expect(descriptionOf(field)).toBe('Enter your name.');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText('Any name')).toBeNull();
  });
});

describe('PasswordField', () => {
  it('shows and hides the password from the keyboard, and does not send the form', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    show(
      <form onSubmit={onSubmit}>
        <PasswordField label="Password" />
      </form>,
    );
    const field = screen.getByLabelText('Password');
    expect(field.getAttribute('type')).toBe('password');

    await user.type(field, 'abc!');
    await user.tab();
    await user.keyboard('{Enter}');
    expect(field.getAttribute('type')).toBe('text');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hide password' }));

    await user.keyboard(' ');
    expect(field.getAttribute('type')).toBe('password');
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('SubmitButton', () => {
  it('while pending, ignores a click and Enter, and keeps the focus', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    show(
      <form onSubmit={onSubmit}>
        <FormField label="Name" />
        <SubmitButton pending pendingText="Sending…">
          Send
        </SubmitButton>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Sending…' });
    await user.click(button);
    expect(document.activeElement).toBe(button);
    await user.type(screen.getByLabelText('Name'), 'Sara{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('Sending…');
  });
});
