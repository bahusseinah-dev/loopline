import { renderLayout, type EmailLocale } from './email-layout.ts';
import type { EmailContent } from './email-sender.ts';

const TEXTS: Record<EmailLocale, { subject: string; intro: string; advice: string }> = {
  en: {
    subject: 'No Loopline account with this email',
    intro: 'Someone asked to reset the password for this email, but it has no Loopline account.',
    advice: 'If it was you, try another email or create an account. If not, ignore this email.',
  },
  ar: {
    subject: 'لا يوجد حساب في Loopline بهذا الإيميل',
    intro: 'طلب شخص إعادة تعيين كلمة المرور لهذا الإيميل، لكن ليس له حساب في Loopline.',
    advice: 'إذا كنت أنت، فجرّب إيميلًا آخر أو أنشئ حسابًا. وإذا لم تكن أنت، فتجاهل هذا الإيميل.',
  },
};

/** Sent instead of a code when somebody resets the password of an email without an account (D153). */
export function renderNoAccountEmail(options: { locale: EmailLocale }): EmailContent {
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
