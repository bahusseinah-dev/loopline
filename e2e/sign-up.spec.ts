import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail } from './mailpit.ts';

// Limits, expiry, resending, failed emails and registered emails are proven by the server and
// page tests. Here: the real browser, app, API, database and email work together.

const PASSWORD = 'camel under the moon';

const LANGUAGES = [
  {
    locale: 'ar-SY',
    dir: 'rtl',
    otherLanguage: 'English',
    name: 'الاسم',
    email: 'الإيميل',
    password: 'كلمة المرور',
    submit: 'إنشاء الحساب',
    codeTitle: 'أدخل الرمز',
    code: 'الرمز',
    resend: /^إعادة إرسال الرمز بعد \d:\d\d$/,
    confirm: 'تأكيد',
    subject: 'رمز التحقق من Loopline',
    // As an Arabic keyboard writes them.
    type: (code: string) => code.replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'.charAt(Number(digit))),
  },
  {
    locale: 'en-US',
    dir: 'ltr',
    otherLanguage: 'العربية',
    name: 'Name',
    email: 'Email',
    password: 'Password',
    submit: 'Create account',
    codeTitle: 'Enter the code',
    code: 'Code',
    resend: /^Resend the code in \d:\d\d$/,
    confirm: 'Confirm',
    subject: 'Your Loopline verification code',
    type: (code: string) => code,
  },
];

for (const text of LANGUAGES) {
  test.describe(text.locale, () => {
    test.use({ locale: text.locale });

    test('signs up with the emailed code and is signed in', async ({ page }) => {
      const email = newEmailAddress();
      await page.goto('/sign-up');

      // Really mirrored: the logo is on the side where reading starts.
      await expect(page.locator('html')).toHaveAttribute('dir', text.dir);
      const logo = await page.getByRole('link', { name: 'Loopline' }).boundingBox();
      const language = await page.getByRole('button', { name: text.otherLanguage }).boundingBox();
      if (logo === null || language === null) throw new Error('the top bar is not visible');
      expect(logo.x > language.x).toBe(text.dir === 'rtl');

      await page.getByLabel(text.name, { exact: true }).fill('Sara');
      await page.getByLabel(text.email, { exact: true }).fill(email);
      await page.getByLabel(text.password, { exact: true }).fill(PASSWORD);
      await page.getByRole('button', { name: text.submit }).click();
      await expect(page).toHaveURL('/sign-up/code');

      // A refresh keeps the page: the server still knows this sign-up from its cookie.
      const codeField = page.getByLabel(text.code, { exact: true });
      await expect(codeField).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { name: text.codeTitle })).toBeVisible();
      await expect(page.getByText(email)).toBeVisible();
      await expect(page.getByRole('button', { name: text.resend })).toBeVisible();

      const { subject, code } = await readCodeEmail(email);
      expect(subject).toBe(text.subject);
      await codeField.pressSequentially(text.type(code));
      await expect(codeField).toHaveValue(code);
      await page.getByRole('button', { name: text.confirm, exact: true }).click();
      await expect(page).toHaveURL('/start');

      const visited: string[] = [];
      page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname));
      await page.goBack();
      await expect(page).toHaveURL('/start');
      expect(visited).toContain('/sign-up');
      expect(visited).not.toContain('/sign-up/code');

      // Loads the app again, so only the session cookie can say who this is.
      await page.goto('/sign-up');
      await expect(page).toHaveURL('/start');
    });
  });
}

test.describe('mistakes', () => {
  test.use({ locale: 'en-US' });

  test('a common password and a wrong code can be corrected', async ({ page }) => {
    const email = newEmailAddress();
    await page.goto('/sign-up');
    const password = page.getByLabel('Password', { exact: true });
    const submit = page.getByRole('button', { name: 'Create account' });
    await page.getByLabel('Name', { exact: true }).fill('Sara');
    await page.getByLabel('Email', { exact: true }).fill(email);

    // Long enough for the page. Only the server knows that it is common.
    await password.fill('password');
    await submit.click();
    await expect(password).toHaveAccessibleDescription(
      'This password is common and easy to guess. Choose another one.',
    );
    await password.fill(PASSWORD);
    await submit.click();
    await expect(page).toHaveURL('/sign-up/code');

    const { code } = await readCodeEmail(email);
    const wrongCode = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    await page.getByLabel('Code', { exact: true }).fill(wrongCode);
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByLabel('Code', { exact: true })).toHaveAccessibleDescription(
      /That code is not correct\. Check the digits and try again\./,
    );

    await page.getByRole('button', { name: 'العربية' }).click();
    const codeField = page.getByLabel('الرمز', { exact: true });
    await expect(codeField).toHaveAccessibleDescription(
      /الرمز غير صحيح\. تأكد من الأرقام وحاول مرة أخرى\./,
    );
    await codeField.fill(code);
    await page.getByRole('button', { name: 'تأكيد', exact: true }).click();
    await expect(page).toHaveURL('/start');
  });
});
