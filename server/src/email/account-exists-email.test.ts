import { describe, expect, it } from 'vitest';
import { renderAccountExistsEmail } from './account-exists-email.ts';

describe('renderAccountExistsEmail', () => {
  it.each([
    [
      'en',
      'ltr',
      'You already have a Loopline account. Someone tried to sign up with this email.',
      'If it was you, sign in instead. If not, ignore this email.',
    ],
    [
      'ar',
      'rtl',
      'لديك حساب في Loopline بالفعل. حاول شخص التسجيل بهذا الإيميل.',
      'إذا كنت أنت، فسجّل الدخول بدلًا من ذلك. وإذا لم تكن أنت، فتجاهل هذا الإيميل.',
    ],
  ] as const)('%s', (locale, dir, intro, advice) => {
    const email = renderAccountExistsEmail({ locale });

    expect(intro).toContain(email.subject);
    expect(email.html).toContain(`<html lang="${locale}" dir="${dir}">`);
    expect(email.html).toContain(intro);
    expect(email.html).toContain(advice);
    expect(email.text).toBe(`${intro}\n\n${advice}\n`);
  });
});
