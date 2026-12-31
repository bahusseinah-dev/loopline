import { escapeHtml } from './email-text.ts';

export type EmailLocale = 'ar' | 'en';

/**
 * The HTML around every email. The subject is escaped here. `body` is not:
 * text of a user must go through `escapeHtml` first.
 */
export function renderLayout(options: {
  locale: EmailLocale;
  subject: string;
  body: string;
}): string {
  const { locale, subject, body } = options;
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  // Some email apps do not know `text-align: start`, so here the side is named.
  const align = locale === 'ar' ? 'right' : 'left';

  // Styles are inline because many email apps drop <style>. `lang` and `dir` are repeated on the
  // inner block because some of them drop the <html> and <body> tags.
  return `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#ffffff;">
<div lang="${locale}" dir="${dir}" style="max-width:432px;margin:0 auto;text-align:${align};font-family:'IBM Plex Sans Arabic',Tahoma,Arial,sans-serif;font-size:16px;line-height:1.6;color:#212529;">
<p style="margin:0 0 24px;font-size:20px;font-weight:bold;color:#0d6efd;">Loopline</p>
${body}
</div>
</body>
</html>
`;
}
