import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail } from './mailpit.ts';

// Failures and other browsers are proven by the server and page tests. Here: the real cookies,
// and the real message between two tabs.

const PASSWORD = 'camel under the moon';

test.describe('ar-SY', () => {
  test.use({ locale: 'ar-SY' });

  test('signing out in one tab signs out both, and the device stays known', async ({
    page,
    context,
  }) => {
    const email = newEmailAddress();
    await page.goto('/sign-up');
    await page.getByLabel('الاسم', { exact: true }).fill('سارة');
    await page.getByLabel('الإيميل', { exact: true }).fill(email);
    await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
    await page.getByLabel('الرمز', { exact: true }).fill((await readCodeEmail(email)).code);
    await page.getByRole('button', { name: 'تأكيد', exact: true }).click();
    await expect(page).toHaveURL('/start');

    const otherTab = await context.newPage();
    await otherTab.goto('/');
    await expect(otherTab.getByRole('button', { name: 'قائمة الحساب' })).toBeVisible();

    await page.getByRole('button', { name: 'قائمة الحساب' }).click();
    await expect(page.getByRole('menu')).toContainText(email);
    await page.getByRole('menuitem', { name: 'تسجيل الخروج' }).click();
    for (const tab of [page, otherTab]) {
      await expect(tab).toHaveURL('/sign-in');
      await expect(tab.getByLabel('الإيميل', { exact: true })).toHaveValue('');
      await expect(tab.getByRole('alert')).toHaveCount(0);
    }
    const names = (await context.cookies()).map((cookie) => cookie.name);
    expect(names).toEqual(['loopline_device']);

    // Loads the app again: also the server says that nobody is signed in.
    await page.goto('/');
    await expect(page).toHaveURL('/sign-in');
    await page.getByLabel('الإيميل', { exact: true }).fill(email);
    await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page.getByRole('button', { name: 'قائمة الحساب' })).toBeVisible();
    await expect(page).toHaveURL('/start');
  });
});
