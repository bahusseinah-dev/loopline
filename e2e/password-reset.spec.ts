import type { Page } from '@playwright/test';
import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail, readSubject } from './mailpit.ts';

// Every error, limit and failed email is proven by the server and page tests. Here: the whole way
// with real emails and cookies, two browsers, and two tabs.

const OLD_PASSWORD = 'camel under the moon';
const NEW_PASSWORD = 'lantern beside the river';

/** With the English page: the language of the page is the language of the account. */
async function signUp(page: Page, name: string, email: string) {
  await page.goto('/sign-up');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(OLD_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await readCodeEmail(email)).code);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page).toHaveURL('/start');
}

test.describe('ar-SY', () => {
  test.use({ locale: 'ar-SY' });

  test('a new password signs in here, and signs out the other browser', async ({
    page,
    browser,
    baseURL,
    extraHTTPHeaders,
  }) => {
    const email = newEmailAddress();
    // The other browser: the account is made there, and stays signed in.
    const other = await browser.newContext({
      locale: 'ar-SY',
      ...(baseURL !== undefined && { baseURL }),
      ...(extraHTTPHeaders && { extraHTTPHeaders }),
    });
    const otherPage = await other.newPage();
    await otherPage.goto('/sign-up');
    await otherPage.getByLabel('الاسم', { exact: true }).fill('سارة');
    await otherPage.getByLabel('الإيميل', { exact: true }).fill(email);
    await otherPage.getByLabel('كلمة المرور', { exact: true }).fill(OLD_PASSWORD);
    await otherPage.getByRole('button', { name: 'إنشاء الحساب' }).click();
    const otherCode = otherPage.getByLabel('الرمز', { exact: true });
    await otherCode.fill((await readCodeEmail(email)).code);
    await otherPage.getByRole('button', { name: 'تأكيد', exact: true }).click();
    await expect(otherPage).toHaveURL('/start');

    await page.goto('/sign-in');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByLabel('الإيميل', { exact: true }).fill(email);
    await page.getByRole('link', { name: 'نسيت كلمة المرور؟' }).press('Enter');
    await expect(page).toHaveURL('/password-reset');
    await expect(page.getByLabel('الإيميل', { exact: true })).toHaveValue(email);
    await page.getByRole('button', { name: 'إرسال الرمز' }).click();
    await expect(page).toHaveURL('/password-reset/code');

    // A refresh keeps the page: the server still knows this reset from its cookie.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'تعيين كلمة مرور جديدة' })).toBeVisible();
    await expect(page.getByText(email)).toHaveCSS('direction', 'ltr');
    const { subject, code } = await readCodeEmail(email, 2);
    expect(subject).toBe('إعادة تعيين كلمة المرور في Loopline');

    const codeField = page.getByLabel('الرمز', { exact: true });
    const password = page.getByLabel('كلمة المرور الجديدة', { exact: true });
    const save = page.getByRole('button', { name: 'حفظ وتسجيل الدخول' });
    await expect(codeField).toHaveCSS('direction', 'ltr');
    await codeField.fill(code);
    // Long enough for the page. Only the server knows that it is common.
    await password.fill('password');
    await save.click();
    await expect(password).toHaveAccessibleDescription(
      'كلمة المرور هذه شائعة وسهلة التخمين. اختر غيرها.',
    );
    await expect(codeField).toHaveValue(code);
    await password.fill(NEW_PASSWORD);
    await save.dblclick();
    await expect(page).toHaveURL('/start');
    expect(await readSubject(email, 3)).toBe('كلمة مرور جديدة لحسابك في Loopline');

    // Back never shows the code page again.
    await page.goBack();
    await expect(page).toHaveURL('/start');

    // The other browser is out as soon as it asks the server.
    await otherPage.evaluate(`window.dispatchEvent(new Event('visibilitychange'))`);
    await expect(otherPage).toHaveURL('/sign-in');
    await expect(otherPage.getByRole('alert')).toHaveText('انتهت جلستك. سجّل الدخول من جديد.');
    await otherPage.getByLabel('الإيميل', { exact: true }).fill(email);
    const otherPassword = otherPage.getByLabel('كلمة المرور', { exact: true });
    const signIn = otherPage.getByRole('button', { name: 'تسجيل الدخول' });
    await otherPassword.fill(OLD_PASSWORD);
    await signIn.click();
    await expect(otherPage.getByRole('alert')).toHaveText('الإيميل أو كلمة المرور غير صحيحة');
    // The new one works, and this browser needs a code again.
    await otherPassword.fill(NEW_PASSWORD);
    await signIn.click();
    await expect(otherPage).toHaveURL('/sign-in/code');
    await other.close();
  });
});

test.describe('en-US', () => {
  test.use({ locale: 'en-US' });

  test('an open tab of somebody else changes at once, and nothing holds the password', async ({
    page,
    context,
  }) => {
    const omar = newEmailAddress();
    const sara = newEmailAddress();
    await signUp(page, 'Omar', omar);
    await context.clearCookies();

    await page.goto('/sign-in');
    await page.getByLabel('Email', { exact: true }).fill(omar);
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await page.getByRole('button', { name: 'Send the code' }).click();
    await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
    const { subject, code } = await readCodeEmail(omar, 2);
    expect(subject).toBe('Reset your Loopline password');

    // Sara signs in on the same browser, and leaves her tab open.
    const tabOfSara = await context.newPage();
    await signUp(tabOfSara, 'Sara', sara);
    await tabOfSara.getByRole('button', { name: 'Account menu' }).click();
    await expect(tabOfSara.getByRole('menu')).toContainText(sara);

    const wrongCode = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    const codeField = page.getByLabel('Code', { exact: true });
    const password = page.getByLabel('New password', { exact: true });
    await codeField.fill(wrongCode);
    await password.fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Save and sign in' }).click();
    await expect(codeField).toHaveAccessibleDescription(/That code is not correct\./);
    await expect(password).toHaveValue(NEW_PASSWORD);
    await codeField.fill(code);
    await page.getByRole('button', { name: 'Save and sign in' }).click();
    await expect(page).toHaveURL('/start');

    // Nobody touched this tab, and its menu is still open.
    await expect(tabOfSara.getByText(sara)).toHaveCount(0);
    await expect(tabOfSara.getByRole('menu')).toContainText(omar);

    const kept = await page.evaluate<string>(
      'JSON.stringify([location.href, history.state, {...localStorage}, {...sessionStorage}])',
    );
    expect(kept).not.toContain('lantern');
  });

  test('an email without an account sees the same pages, and opening the code page directly explains', async ({
    page,
  }) => {
    await page.goto('/password-reset/code');
    await expect(page).toHaveURL('/password-reset');
    await expect(page.getByRole('alert')).toHaveText('This password reset has ended. Start again.');

    const email = newEmailAddress();
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Send the code' }).click();
    await expect(page).toHaveURL('/password-reset/code');
    await expect(page.locator('main')).toContainText(
      `We sent an email to ${email}. If it has a Loopline account, you will find a 6-digit code that works for 10 minutes.`,
    );
    expect(await readSubject(email, 1)).toBe('No Loopline account with this email');
    await page.getByLabel('Code', { exact: true }).fill('482915');
    await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Save and sign in' }).click();
    await expect(page.getByLabel('Code', { exact: true })).toHaveAccessibleDescription(
      /That code is not correct\./,
    );
  });
});
