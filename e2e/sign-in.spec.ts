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
    await expect(page).toHaveURL('/start');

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
    await expect(page).toHaveURL('/start');

    // Without a session, but the device cookie stays. sign-out.spec.ts uses the real button.
    await context.clearCookies({ name: 'loopline_session' });
    const visited: string[] = [];
    page.on('framenavigated', (frame) => visited.push(new URL(frame.url()).pathname));
    await signIn();
    await expect(page).toHaveURL('/start');
    expect(visited).toContain('/sign-in');
    expect(visited).not.toContain('/sign-in/code');

    // Loads the app again, so only the session cookie can say who this is.
    await page.goto('/sign-in');
    await expect(page).toHaveURL('/start');
  });
});

test.describe('en-US', () => {
  test.use({ locale: 'en-US' });

  test('a wrong password, the correct one, and then the session ends', async ({
    page,
    context,
  }) => {
    const email = newEmailAddress();
    await page.goto('/sign-up');
    await page.getByLabel('Name', { exact: true }).fill('Sara');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByLabel('Code', { exact: true }).fill((await readCodeEmail(email)).code);
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    const home = page.getByRole('heading', { name: 'How do you want to start?' });
    await expect(home).toBeVisible();

    // Never signed in on this page since it was loaded, so there is no message.
    await context.clearCookies({ name: 'loopline_session' });
    await page.goto('/');
    await expect(page).toHaveURL('/sign-in');
    const password = page.getByLabel('Password', { exact: true });
    await expect(password).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    await page.getByLabel('Email', { exact: true }).fill(email);
    await password.fill('camel under the sun');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect');
    await password.fill(PASSWORD);
    // After signing in the app also asks who the user is. While that request runs, coming back to
    // the tab would send no second one, and nobody would notice that the cookie is gone.
    const whoAmI = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/auth/me' && response.ok(),
    );
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(home).toBeVisible();
    await whoAmI;

    // The app asks who the user is when somebody comes back to the tab.
    await context.clearCookies({ name: 'loopline_session' });
    await page.evaluate(`window.dispatchEvent(new Event('visibilitychange'))`);
    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByRole('alert')).toHaveText('Your session has ended. Sign in again.');

    await page.reload();
    await expect(password).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
