import { describe, expect, it } from 'vitest';
import { renderNoAccountEmail } from './no-account-email.ts';
import { renderPasswordChangedEmail } from './password-changed-email.ts';

const cases = [
  [
    'no account',
    renderNoAccountEmail,
    'en',
    'ltr',
    'No Loopline account with this email',
    'Someone asked to reset the password for this email, but it has no Loopline account.',
    'If it was you, try another email or create an account. If not, ignore this email.',
  ],
  [
    'no account',
    renderNoAccountEmail,
    'ar',
    'rtl',
    'لا يوجد حساب في Loopline بهذا الإيميل',
    'طلب شخص إعادة تعيين كلمة المرور لهذا الإيميل، لكن ليس له حساب في Loopline.',
    'إذا كنت أنت، فجرّب إيميلًا آخر أو أنشئ حسابًا. وإذا لم تكن أنت، فتجاهل هذا الإيميل.',
  ],
  [
    'password changed',
    renderPasswordChangedEmail,
    'en',
    'ltr',
    'A new password for your Loopline account',
    'A new password was set for your Loopline account.',
    'If it was you, there is nothing to do. If not, secure your email account first, then reset your password.',
  ],
  [
    'password changed',
    renderPasswordChangedEmail,
    'ar',
    'rtl',
    'كلمة مرور جديدة لحسابك في Loopline',
    'عُيّنت كلمة مرور جديدة لحسابك في Loopline.',
    'إذا كنت أنت، فلا داعي لفعل شيء. وإذا لم تكن أنت، فأمّن حساب إيميلك أولًا، ثم أعد تعيين كلمة المرور.',
  ],
] as const;

describe('the emails of a password reset that hold no code', () => {
  it.each(cases)('%s, %#', (_name, render, locale, dir, subject, intro, advice) => {
    const email = render({ locale });

    expect(email.subject).toBe(subject);
    expect(email.html).toContain(`<html lang="${locale}" dir="${dir}">`);
    expect(email.html).toContain(intro);
    expect(email.html).toContain(advice);
    expect(email.text).toBe(`${intro}\n\n${advice}\n`);
    // A person who reads quickly must not take another number for the code.
    expect(email.text).not.toMatch(/\d/);
  });
});
