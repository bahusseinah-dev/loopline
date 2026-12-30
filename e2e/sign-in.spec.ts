import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail } from './mailpit.ts';

// Wrong codes, limits, expiry and failed emails are proven by the server and page tests. Here:
// the real cookies decide whether a browser is known.

const PASSWORD = 'camel under the moon';

test.describe('ar-SY', () => {
  test.use({ locale: 'ar-SY' });

  test('a new browser needs the code once, and then no more', async ({ page, context }) => {
    const email = newEmailAddress();
    await page.goto('/sign-up');
    await page.getByLabel('الاسم', { exact: true }).fill('Sara');
    await page.getByLabel('الإيميل', { exact: true }).fill(email);
    await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
    const codeField = page.getByLabel('الرمز', { exact: true });
    await codeField.fill((await readCodeEmail(email)).code);
    await page.getByRole('button', { name: 'تأكيد', exact: true }).click();
    await expect(page).toHaveURL('/');

    const signIn = async () => {
      await page.goto('/sign-in');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await page.getByLabel('الإيميل', { exact: true }).fill(email);
      await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
      await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    };

    // Without its cookies the server cannot tell this browser from a new one (S1.4).
    await context.clearCookies();
    await signIn();
    await expect(page).toHaveURL('/sign-in/code');
    await expect(page.getByRole('heading', { name: 'تأكيد الجهاز الجديد' })).toBeVisible();
    await page.reload();
    await expect(page.getByText(email)).toBeVisible();

    const { subject, code } = await readCodeEmail(email, 2);
    expect(subject).toBe('دخول من جهاز جديد');
    await codeField.fill(code);
    await page.getByRole('button', { name: 'تأكيد', exact: true }).click();
    await expect(page).toHaveURL('/');

    // Signed out, but the device cookie stays. There is no sign-out button before task 15.
    await context.clearCookies({ name: 'loopline_session' });
    const visited: string[] = [];
    page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname));
    await signIn();
    await expect(page).toHaveURL('/');
    expect(visited).toContain('/sign-in');
    expect(visited).not.toContain('/sign-in/code');

    // Loads the app again, so only the session cookie can say who this is.
    await page.goto('/sign-in');
    await expect(page).toHaveURL('/');
  });
});
