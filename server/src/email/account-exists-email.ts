import { renderLayout, type EmailLocale } from './email-layout.ts';
import type { EmailContent } from './email-sender.ts';

const TEXTS: Record<EmailLocale, { subject: string; intro: string; advice: string }> = {
  en: {
    subject: 'You already have a Loopline account',
    intro: 'You already have a Loopline account. Someone tried to sign up with this email.',
    advice: 'If it was you, sign in instead. If not, ignore this email.',
  },
  ar: {
    subject: 'لديك حساب في Loopline بالفعل',
    intro: 'لديك حساب في Loopline بالفعل. حاول شخص التسجيل بهذا الإيميل.',
    advice: 'إذا كنت أنت، فسجّل الدخول بدلًا من ذلك. وإذا لم تكن أنت، فتجاهل هذا الإيميل.',
  },
};

/** Sent instead of a code when somebody signs up with an email that has an account (D139). */
export function renderAccountExistsEmail(options: { locale: EmailLocale }): EmailContent {
  const { locale } = options;
  const { subject, intro, advice } = TEXTS[locale];

  const html = renderLayout({
    locale,
    subject,
    body: `<p style="margin:0 0 16px;">${intro}</p>
<p style="margin:0;">${advice}</p>`,
  });

  return { subject, html, text: `${intro}\n\n${advice}\n` };
}
