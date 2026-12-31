import type { Page } from '@playwright/test';
import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail, readSubject } from './mailpit.ts';

// Every error, limit and moment is proven by the server and page tests. Here: real cookies, with
// two browsers, and two tabs in one of them.

const OLD_PASSWORD = 'camel under the moon';
const NEW_PASSWORD = 'lantern beside the river';

const TEXTS = {
  'en-US': {
    dir: 'ltr',
    name: 'Name',
    email: 'Email',
    password: 'Password',
    create: 'Create account',
    code: 'Code',
    confirm: 'Confirm',
    signIn: 'Sign in',
    noCode: "I don't code",
    continue: 'Continue',
    open: 'Change password',
    current: 'Current password',
    next: 'New password',
    save: 'Save new password',
    wrong: /Current password is incorrect\./,
    changed: 'Your password was changed. You are signed out on your other devices.',
    ended: 'Your session has ended. Sign in again.',
    subject: 'A new password for your Loopline account',
  },
  'ar-SY': {
    dir: 'rtl',
    name: 'الاسم',
    email: 'الإيميل',
    password: 'كلمة المرور',
    create: 'إنشاء الحساب',
    code: 'الرمز',
    confirm: 'تأكيد',
    signIn: 'تسجيل الدخول',
    noCode: 'لا أبرمج',
    continue: 'متابعة',
    open: 'تغيير كلمة المرور',
    current: 'كلمة المرور الحالية',
    next: 'كلمة المرور الجديدة',
    save: 'حفظ كلمة المرور الجديدة',
    wrong: /كلمة المرور الحالية غير صحيحة\./,
    changed: 'تم تغيير كلمة المرور. خرجت من حسابك على أجهزتك الأخرى.',
    ended: 'انتهت جلستك. سجّل الدخول من جديد.',
    subject: 'كلمة مرور جديدة لحسابك في Loopline',
  },
} as const;

/** The app asks who is signed in when somebody comes back to the tab. */
const comeBackTo = (page: Page) =>
  Promise.all([
    page.waitForResponse('**/api/auth/me'),
    page.evaluate(`window.dispatchEvent(new Event('visibilitychange'))`),
  ]);

for (const locale of ['en-US', 'ar-SY'] as const) {
  const text = TEXTS[locale];

  test.describe(locale, () => {
    test.use({ locale });

    test('a new password keeps every tab here, and signs out the other browser', async ({
      page,
      context,
      browser,
      baseURL,
      extraHTTPHeaders,
    }) => {
      const field = (where: Page, label: string) => where.getByLabel(label, { exact: true });
      const button = (where: Page, name: string) =>
        where.getByRole('button', { name, exact: true });

      const email = newEmailAddress();
      await page.goto('/sign-up');
      await expect(page.locator('html')).toHaveAttribute('dir', text.dir);
      await field(page, text.name).fill('Sara');
      await field(page, text.email).fill(email);
      await field(page, text.password).fill(OLD_PASSWORD);
      await button(page, text.create).click();
      await field(page, text.code).fill((await readCodeEmail(email)).code);
      await button(page, text.confirm).click();
      await expect(page).toHaveURL('/start');
      await page.goto('/profile');
      await page.getByRole('checkbox', { name: text.noCode }).check();
      await expect(button(page, text.open)).toHaveCount(0);
      await button(page, text.continue).click();
      await expect(page).toHaveURL('/start');

      const other = await browser.newContext({
        locale,
        ...(baseURL !== undefined && { baseURL }),
        ...(extraHTTPHeaders && { extraHTTPHeaders }),
      });
      const otherPage = await other.newPage();
      await otherPage.goto('/sign-in');
      await field(otherPage, text.email).fill(email);
      await field(otherPage, text.password).fill(OLD_PASSWORD);
      await button(otherPage, text.signIn).click();
      await field(otherPage, text.code).fill((await readCodeEmail(email, 2)).code);
      await button(otherPage, text.confirm).click();
      await expect(otherPage).toHaveURL('/start');

      const secondTab = await context.newPage();
      await secondTab.goto('/start');

      await page.goto('/profile');
      await button(page, text.open).click();
      await expect(field(page, text.current)).toBeFocused();
      await field(page, text.current).fill('not the password');
      await field(page, text.next).fill(NEW_PASSWORD);
      await button(page, text.save).click();
      await expect(field(page, text.current)).toHaveAccessibleDescription(text.wrong);
      await expect(field(page, text.next)).toHaveValue(NEW_PASSWORD);
      await expect(page).toHaveURL('/profile');

      const tokenOf = async () =>
        (await context.cookies()).find(({ name }) => name === 'loopline_session')?.value;
      const oldToken = await tokenOf();
      await field(page, text.current).fill(OLD_PASSWORD);
      await button(page, text.save).dblclick();
      await expect(page.getByText(text.changed)).toBeVisible();
      await expect(field(page, text.current)).toHaveCount(0);
      expect(await tokenOf()).not.toBe(oldToken);
      expect(await readSubject(email, 3)).toBe(text.subject);

      const kept = await page.evaluate<string>(
        'JSON.stringify([location.href, history.state, {...localStorage}, {...sessionStorage}])',
      );
      for (const word of ['lantern', 'camel']) expect(kept).not.toContain(word);

      // Both tabs here stay signed in, also after a refresh.
      await comeBackTo(secondTab);
      await expect(secondTab).toHaveURL('/start');
      await secondTab.reload();
      await expect(secondTab).toHaveURL('/start');
      await page.reload();
      await expect(button(page, text.open)).toBeVisible();

      // The other browser is out, and needs a code again with the new password.
      await comeBackTo(otherPage);
      await expect(otherPage).toHaveURL('/sign-in');
      await expect(otherPage.getByRole('alert')).toHaveText(text.ended);
      await field(otherPage, text.email).fill(email);
      await field(otherPage, text.password).fill(NEW_PASSWORD);
      await button(otherPage, text.signIn).click();
      await expect(otherPage).toHaveURL('/sign-in/code');
      await other.close();
    });
  });
}
