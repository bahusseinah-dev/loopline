import { renderLayout, type EmailLocale } from './email-layout.ts';
import type { EmailContent } from './email-sender.ts';
import { escapeHtml, isolate, oneLine } from './email-text.ts';

/** How long an invitation works. The email says it, so the invitation must use this value too. */
export const INVITATION_VALID_DAYS = 7;
const DAYS = String(INVITATION_VALID_DAYS);

type Texts = {
  fromName: (inviter: string) => string;
  subject: (company: string) => string;
  /** No "your manager" and no "he" or "she": anybody may be the inviter (D164). */
  lead: (inviter: string, company: string) => string;
  about: string;
  button: { account: string; new: string };
  validity: string;
  useButton: string;
  useLink: string;
  footer: string;
};

const TEXTS: Record<EmailLocale, Texts> = {
  en: {
    fromName: (inviter) => `${inviter} via Loopline`,
    subject: (company) => `Invitation to join ${company}`,
    lead: (inviter, company) => `${inviter} invited you to join ${company} on Loopline.`,
    about:
      'Loopline is a project management tool for software teams: the team sees its tasks in one place, and each developer asks for the task they want to work on.',
    button: { account: 'View the invitation', new: 'Create an account and view the invitation' },
    validity: `The link works for ${DAYS} days, and only with this email address.`,
    useButton: 'Use the button above to answer.',
    useLink: 'Use the link above to answer.',
    footer: 'If you do not know the sender, ignore this email.',
  },
  ar: {
    fromName: (inviter) => `${inviter} عبر Loopline`,
    subject: (company) => `دعوة للانضمام إلى ${company}`,
    lead: (inviter, company) => `وصلتك دعوة من ${inviter} للانضمام إلى ${company} على Loopline.`,
    about:
      'Loopline أداة لإدارة مشاريع البرمجة: يرى الفريق مهامه في مكان واحد، ويطلب كل مطوّر المهمة التي يريد العمل عليها.',
    button: { account: 'عرض الدعوة', new: 'إنشاء حساب وعرض الدعوة' },
    validity: `الرابط صالح لمدة ${DAYS} أيام، ويعمل مع هذا الإيميل فقط.`,
    useButton: 'استخدم الزر أعلاه للرد.',
    useLink: 'استخدم الرابط أعلاه للرد.',
    footer: 'إذا كنت لا تعرف المرسل، فتجاهل هذا الإيميل.',
  },
};

const isolated = (tag: 'strong' | 'span', name: string) =>
  `<${tag} dir="auto" style="unicode-bidi:isolate;">${escapeHtml(name)}</${tag}>`;

/**
 * `new` is for an email without an account: it explains Loopline, and repeats the first line in
 * the other language, because nobody knows which one the person reads (D90).
 */
export function renderInvitationEmail(options: {
  kind: 'account' | 'new';
  locale: EmailLocale;
  inviter: { name: string; email: string };
  companyName: string;
  message: string | null;
  /** Holds the token. Never log it. */
  link: string;
}): EmailContent {
  const { kind, locale, message, link } = options;
  const inviter = oneLine(options.inviter.name);
  const company = oneLine(options.companyName);
  const texts = TEXTS[locale];
  const isNew = kind === 'new';
  const otherLocale = locale === 'ar' ? 'en' : 'ar';
  const other = TEXTS[otherLocale];

  const subject = texts.subject(company);
  const otherAlign = otherLocale === 'ar' ? 'right' : 'left';
  const otherDir = otherLocale === 'ar' ? 'rtl' : 'ltr';

  const html = renderLayout({
    locale,
    subject,
    body: [
      `<p style="margin:0 0 16px;">${texts.lead(isolated('strong', inviter), isolated('strong', company))}</p>`,
      message !== null &&
        `<p dir="auto" style="margin:0 0 16px;padding:16px;background-color:#e7f1ff;border-radius:8px;">${escapeHtml(message).replaceAll('\n', '<br>')}</p>`,
      isNew && `<p style="margin:0 0 16px;">${texts.about}</p>`,
      `<p style="margin:0 0 16px;"><a href="${escapeHtml(link)}" style="display:block;padding:12px 16px;text-align:center;background-color:#0d6efd;border-radius:8px;font-weight:bold;color:#ffffff;text-decoration:none;">${texts.button[kind]}</a></p>`,
      `<p style="margin:0 0 16px;">${texts.validity}</p>`,
      isNew &&
        `<p lang="${otherLocale}" dir="${otherDir}" style="margin:0 0 16px;text-align:${otherAlign};font-size:14px;color:#565e64;">${other.lead(isolated('span', inviter), isolated('span', company))} ${other.useButton}</p>`,
      `<p style="margin:0;font-size:14px;color:#565e64;">${texts.footer}</p>`,
    ]
      .filter((part) => part !== false)
      .join('\n'),
  });

  const text = [
    texts.lead(isolate(inviter), isolate(company)),
    message,
    isNew && texts.about,
    `${texts.button[kind]}:\n${link}`,
    texts.validity,
    isNew && `${other.lead(isolate(inviter), isolate(company))} ${other.useLink}`,
    texts.footer,
  ]
    .filter((part) => part !== null && part !== false)
    .join('\n\n');

  return {
    subject,
    html,
    text: `${text}\n`,
    fromName: texts.fromName(inviter),
    replyTo: options.inviter.email,
  };
}
