import { renderLayout, type EmailLocale } from './email-layout.ts';
import type { EmailContent } from './email-sender.ts';

const TEXTS: Record<EmailLocale, { subject: string; intro: string; advice: string }> = {
  en: {
    subject: 'A new password for your Loopline account',
    intro: 'A new password was set for your Loopline account.',
    advice:
      'If it was you, there is nothing to do. If not, secure your email account first, then reset your password.',
  },
  ar: {
    subject: 'كلمة مرور جديدة لحسابك في Loopline',
    intro: 'عُيّنت كلمة مرور جديدة لحسابك في Loopline.',
    advice:
      'إذا كنت أنت، فلا داعي لفعل شيء. وإذا لم تكن أنت، فأمّن حساب إيميلك أولًا، ثم أعد تعيين كلمة المرور.',
  },
};

/** Tells the owner, in case somebody else did it. It never holds the password (D153). */
export function renderPasswordChangedEmail(options: { locale: EmailLocale }): EmailContent {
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
