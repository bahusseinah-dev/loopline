import { describe, expect, it } from 'vitest';
import { renderLayout } from './email-layout.ts';
import { escapeHtml, oneLine } from './email-text.ts';
import { renderInvitationEmail } from './invitation-email.ts';

const LINK = 'https://app.loopline.test/invitations#a-token';
const EVIL = `<img src=x onerror="alert('1')">&`;
const EVIL_ESCAPED = '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;';

const OPTIONS = {
  kind: 'new',
  locale: 'en',
  inviter: { name: 'Sara Alahmad', email: 'sara@example.com' },
  companyName: 'Nasaq Software',
  message: 'Hi Omar',
  link: LINK,
} as const;

/** The words without the tags and the characters around names, as a person reads them. */
const read = (text: string) =>
  text.replaceAll(/<style[\s\S]*?<\/style>|<[^>]+>|[\u2068\u2069]/g, '').replaceAll(/\s+/g, ' ');

describe('the invitation email', () => {
  it.each([
    [
      'en',
      'Invitation to join Nasaq Software',
      'Sara Alahmad via Loopline',
      'Sara Alahmad invited you to join Nasaq Software on Loopline.',
      'Loopline is a project management tool for software teams',
      'Create an account and view the invitation',
      'The link works for 7 days, and only with this email address.',
      'وصلتك دعوة من Sara Alahmad للانضمام إلى Nasaq Software على Loopline.',
      'If you do not know the sender, ignore this email.',
    ],
    [
      'ar',
      'دعوة للانضمام إلى Nasaq Software',
      'Sara Alahmad عبر Loopline',
      'وصلتك دعوة من Sara Alahmad للانضمام إلى Nasaq Software على Loopline.',
      'Loopline أداة لإدارة مشاريع البرمجة',
      'إنشاء حساب وعرض الدعوة',
      'الرابط صالح لمدة 7 أيام، ويعمل مع هذا الإيميل فقط.',
      'Sara Alahmad invited you to join Nasaq Software on Loopline.',
      'إذا كنت لا تعرف المرسل، فتجاهل هذا الإيميل.',
    ],
  ] as const)('without an account (%s)', (locale, subject, fromName, lead, ...others) => {
    const email = renderInvitationEmail({ ...OPTIONS, locale });

    expect(email).toMatchObject({ subject, fromName, replyTo: 'sara@example.com' });
    expect(email.html).toContain(
      `<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">`,
    );
    expect(email.html).toContain(`href="${LINK}"`);
    expect(email.text).toContain(LINK);
    for (const text of [read(email.html), read(email.text)]) {
      let from = 0;
      for (const part of [lead, 'Hi Omar', ...others]) {
        const at = text.indexOf(part, from);
        expect(at, part).toBeGreaterThanOrEqual(from);
        from = at;
      }
    }
  });

  it.each([
    ['en', 'View the invitation', 'project management', 'وصلتك'],
    ['ar', 'عرض الدعوة', 'أداة لإدارة', 'invited you'],
  ] as const)(
    'with an account: no introduction, one language (%s)',
    (locale, button, ...absent) => {
      const { html, text } = renderInvitationEmail({ ...OPTIONS, locale, kind: 'account' });
      for (const content of [html, text]) {
        expect(content).toContain(button);
        for (const words of absent) expect(content).not.toContain(words);
      }
    },
  );

  it('without a message there is no box for it', () => {
    const { html, text } = renderInvitationEmail({ ...OPTIONS, message: null });
    expect(html).not.toContain('#e7f1ff');
    expect(html + text).not.toContain('null');
  });

  it.each(['name', 'company', 'message'])('shows HTML in the %s as text', (field) => {
    const { html } = renderInvitationEmail({
      ...OPTIONS,
      ...(field === 'name' && { inviter: { name: EVIL, email: 'sara@example.com' } }),
      ...(field === 'company' && { companyName: EVIL }),
      ...(field === 'message' && { message: EVIL }),
    });
    expect(html).not.toContain('<img');
    expect(html).toContain(EVIL_ESCAPED);
  });

  it('keeps the lines of the message', () => {
    const { html, text } = renderInvitationEmail({ ...OPTIONS, message: 'One <br>\nTwo\n\nThree' });
    expect(html).toContain('One &lt;br&gt;<br>Two<br><br>Three');
    expect(text).toContain('One <br>\nTwo\n\nThree');
  });

  it('a name cannot start a new line, or turn the text around it', () => {
    const name = 'Sara\r\nBcc: x@evil.example\u2028\u202eenilpooL';
    const email = renderInvitationEmail({
      ...OPTIONS,
      inviter: { name, email: 'sara@example.com' },
      companyName: name,
    });
    const clean = 'Sara Bcc: x@evil.example enilpooL';
    expect(email.fromName).toBe(`${clean} via Loopline`);
    expect(email.subject).toBe(`Invitation to join ${clean}`);
    expect(email.html + email.text).not.toMatch(/[\r\u2028\u202e]/);
  });
});

describe('text of a user', () => {
  it('escapeHtml changes only the five characters', () => {
    expect(escapeHtml(`a & b < c > d " e ' f سارة`)).toBe(
      'a &amp; b &lt; c &gt; d &quot; e &#39; f سارة',
    );
  });

  it('oneLine leaves a normal name alone', () => {
    for (const name of ['سارة الأحمد', "Jean-Luc O'Neil", '李 小龙'])
      expect(oneLine(name)).toBe(name);
  });

  it('the layout escapes the subject', () => {
    const html = renderLayout({ locale: 'en', subject: `</title>${EVIL}`, body: '' });
    expect(html).toContain(`<title>&lt;/title&gt;${EVIL_ESCAPED}</title>`);
  });
});
