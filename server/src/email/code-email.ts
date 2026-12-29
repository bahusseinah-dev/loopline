import type { EmailContent } from './email-sender.ts';

export type CodeEmailPurpose = 'sign_up' | 'new_device';
export type EmailLocale = 'ar' | 'en';

/** How long a code works. The email says it, so the code itself must use this value too. */
export const CODE_VALID_MINUTES = 10;

type Wording = { subject: string; intro: string; footer: string };
type LocaleTexts = { validity: string } & Record<CodeEmailPurpose, Wording>;

// The types make a missing translation fail the type check.
const TEXTS: Record<EmailLocale, LocaleTexts> = {
  en: {
    validity: `This code works for ${String(CODE_VALID_MINUTES)} minutes.`,
    sign_up: {
      subject: 'Your Loopline verification code',
      intro: 'Use this code to confirm your email:',
      footer: "If you didn't ask for this, ignore this email.",
    },
    new_device: {
      subject: 'Sign-in from a new device',
      intro: 'Use this code to finish signing in from a new device:',
      footer: "If this wasn't you, don't share this code.",
    },
  },
  ar: {
    validity: `الرمز صالح لمدة ${String(CODE_VALID_MINUTES)} دقائق.`,
    sign_up: {
      subject: 'رمز التحقق من Loopline',
      intro: 'استخدم هذا الرمز لتأكيد إيميلك:',
      footer: 'إذا لم تطلب هذا الرمز، فتجاهل هذا الإيميل.',
    },
    new_device: {
      subject: 'دخول من جهاز جديد',
      intro: 'استخدم هذا الرمز لإكمال الدخول من جهاز جديد:',
      footer: 'إذا لم تكن أنت، فلا تشارك هذا الرمز مع أحد.',
    },
  },
};

/** The code is never in the subject: subjects show up in notifications and in mail server logs. */
export function renderCodeEmail(options: {
  purpose: CodeEmailPurpose;
  locale: EmailLocale;
  code: string;
}): EmailContent {
  const { purpose, locale, code } = options;
  // Everything else in the email is our own text, so this check is all the escaping it needs.
  if (!/^[0-9]{6}$/.test(code)) throw new Error('a verification code must be 6 digits');

  const { validity } = TEXTS[locale];
  const { subject, intro, footer } = TEXTS[locale][purpose];
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  // Some email apps do not know `text-align: start`, so here the side is named.
  const align = locale === 'ar' ? 'right' : 'left';

  // Styles are inline because many email apps drop <style>. `lang` and `dir` are repeated on the
  // inner block because some of them drop the <html> and <body> tags.
  const html = `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${subject}</title>
</head>
<body style="margin:0;padding:24px;background-color:#ffffff;">
<div lang="${locale}" dir="${dir}" style="max-width:432px;margin:0 auto;text-align:${align};font-family:'IBM Plex Sans Arabic',Tahoma,Arial,sans-serif;font-size:16px;line-height:1.6;color:#212529;">
<p style="margin:0 0 24px;font-size:20px;font-weight:bold;color:#0d6efd;">Loopline</p>
<p style="margin:0 0 16px;">${intro}</p>
<p style="margin:0 0 16px;padding:16px;text-align:center;background-color:#e7f1ff;border-radius:8px;"><span dir="ltr" style="direction:ltr;unicode-bidi:isolate;font-size:32px;font-weight:bold;letter-spacing:8px;">${code}</span></p>
<p style="margin:0 0 16px;">${validity}</p>
<p style="margin:0;font-size:14px;color:#565e64;">${footer}</p>
</div>
</body>
</html>
`;

  return { subject, html, text: `${intro}\n\n${code}\n\n${validity}\n\n${footer}\n` };
}
