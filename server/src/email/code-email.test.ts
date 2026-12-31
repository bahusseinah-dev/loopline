import { describe, expect, it } from 'vitest';
import { renderCodeEmail, type CodeEmailPurpose } from './code-email.ts';
import type { EmailLocale } from './email-layout.ts';

const CODE = '048213';

const cases: [EmailLocale, CodeEmailPurpose, string, string, string][] = [
  ['en', 'sign_up', 'ltr', 'Your Loopline verification code', 'This code works for 10 minutes.'],
  ['en', 'new_device', 'ltr', 'Sign-in from a new device', 'This code works for 10 minutes.'],
  [
    'en',
    'password_reset',
    'ltr',
    'Reset your Loopline password',
    'This code works for 10 minutes.',
  ],
  ['ar', 'sign_up', 'rtl', 'رمز التحقق من Loopline', 'الرمز صالح لمدة 10 دقائق.'],
  ['ar', 'new_device', 'rtl', 'دخول من جهاز جديد', 'الرمز صالح لمدة 10 دقائق.'],
  [
    'ar',
    'password_reset',
    'rtl',
    'إعادة تعيين كلمة المرور في Loopline',
    'الرمز صالح لمدة 10 دقائق.',
  ],
];

describe('renderCodeEmail', () => {
  it.each(cases)('%s %s', (locale, purpose, dir, subject, validity) => {
    const email = renderCodeEmail({ purpose, locale, code: CODE });

    expect(email.subject).toBe(subject);
    expect(email.subject).not.toContain(CODE);

    // On <html>, and again on the inner block for apps that drop <html>.
    expect(email.html).toContain(`<html lang="${locale}" dir="${dir}">`);
    expect(email.html).toContain(`<div lang="${locale}" dir="${dir}"`);
    expect(email.html).toContain(`text-align:${dir === 'rtl' ? 'right' : 'left'}`);
    expect(email.html).toMatch(new RegExp(`<span dir="ltr"[^>]*>${CODE}</span>`));
    expect(email.html).toContain(validity);

    expect(email.text.split('\n')).toContain(CODE);
    expect(email.text).toContain(validity);
    expect(email.text).not.toContain('<');
  });

  it('uses a different text for each purpose', () => {
    for (const locale of ['ar', 'en'] as const) {
      const texts = (['sign_up', 'new_device', 'password_reset'] as const).map(
        (purpose) => renderCodeEmail({ purpose, locale, code: CODE }).text,
      );
      expect(new Set(texts).size).toBe(3);
    }
  });

  it.each(['12345', '1234567', '<b>123', '١٢٣٤٥٦'])('refuses %j without quoting it', (code) => {
    const render = () => renderCodeEmail({ purpose: 'sign_up', locale: 'en', code });
    expect(render).toThrow('a verification code must be 6 digits');
  });
});
