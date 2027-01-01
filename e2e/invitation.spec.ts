import type { Page } from '@playwright/test';
import { expect, newEmailAddress, test } from './fixtures.ts';
import {
  ARABIC,
  ENGLISH,
  field,
  heading,
  openCompany,
  PASSWORD,
  press,
  signUp,
} from './invitation-world.ts';
import { readCodeEmail, readInvitationLink } from './mailpit.ts';

// Every state of the link, and every error, is proven by the page and server tests. Here: the
// real email, the real cookies, and the storage and history of a real browser.

/** Everything that this page sends to the server, except the one body that needs the token. */
function recordRequests(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (request) => {
    const isOpen = new URL(request.url()).pathname === '/api/received-invitations/open';
    const headers = JSON.stringify(request.headers());
    sent.push(request.url(), headers, isOpen ? '' : (request.postData() ?? ''));
  });
  return sent;
}

for (const text of [ARABIC, ENGLISH]) {
  test.describe(text.locale, () => {
    test.use({ locale: text.locale });

    test('a new person: from the email to the welcome page', async ({ page, browser }) => {
      const { invite } = await openCompany(browser, text);
      const email = newEmailAddress();
      await invite({ email });
      const { subject, link } = await readInvitationLink(email);
      expect(subject).toBe(text.subject);
      const token = new URL(link).hash.slice(1);
      const sent = recordRequests(page);

      await page.goto(link);
      await expect(page).toHaveURL('/sign-up');
      await expect(page.locator('html')).toHaveAttribute('dir', text.dir);
      await page.reload();
      await expect(page.getByText(text.box)).toBeVisible();
      await expect(field(page, text.email)).toHaveValue(email);
      await field(page, text.name).fill('Omar');
      await field(page, text.password).fill(PASSWORD);
      await press(page, text.signUp);
      await expect(page).toHaveURL('/sign-up/code');
      await page.reload();
      await field(page, text.code).fill((await readCodeEmail(email, 2)).code);
      await press(page, text.confirm);

      await expect(page).toHaveURL('/invitations');
      await heading(page, text.join);
      await page.reload();
      await heading(page, text.join);
      await press(page, text.accept);
      await expect(page).toHaveURL('/profile');
      await page.getByRole('checkbox', { name: 'Backend' }).check();
      await press(page, text.continue);
      await heading(page, text.welcome);
      await expect(page.getByText(text.employee)).toBeVisible();

      expect(sent.join('\n')).not.toContain(token);
      expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
      expect(await page.evaluate('JSON.stringify(history.state)')).not.toContain(token);
    });
  });
}

test.describe('en-US, with an account', () => {
  test.use({ locale: 'en-US' });

  test('a new device, invited as a CEO', async ({ page, browser }) => {
    const { invite } = await openCompany(browser);
    const other = await browser.newContext({ locale: 'en-US' });
    const email = await signUp(await other.newPage(), 'Omar');
    await invite({ email, role: 'ceo' });

    await page.goto((await readInvitationLink(email, 2)).link);
    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByText(ENGLISH.box)).toBeVisible();
    await field(page, 'Password').fill(PASSWORD);
    await press(page, 'Sign in');
    await expect(page).toHaveURL('/sign-in/code');
    await page.reload();
    await field(page, 'Code').fill((await readCodeEmail(email, 3)).code);
    await press(page, 'Confirm');
    await heading(page, ENGLISH.join);
    await press(page, 'Accept');
    await page.getByRole('checkbox', { name: 'Backend' }).check();
    await press(page, 'Continue');
    await heading(page, ENGLISH.welcome);
    await expect(page.getByText('You are a CEO of this company.')).toBeVisible();
  });

  test('the wrong account signs out, and the right one answers', async ({ page, browser }) => {
    const { invite } = await openCompany(browser);
    const invited = await signUp(page, 'Omar');
    await press(page, 'Account menu');
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/sign-in');
    const wrong = await signUp(page, 'Lina');
    await invite({ email: invited });

    await page.goto((await readInvitationLink(invited, 2)).link);
    await heading(page, 'This invitation is for another email');
    await expect(page.getByText(`you are signed in as ${wrong}`)).toBeVisible();
    await press(page, 'Sign out');
    await expect(page).toHaveURL('/sign-in');
    await expect(field(page, 'Email')).toHaveValue(invited);
    // This browser knows Omar, so there is no code.
    await field(page, 'Password').fill(PASSWORD);
    await press(page, 'Sign in');
    await heading(page, ENGLISH.join);
  });

  test('declines without the link, which is then used up', async ({ page, browser }) => {
    const { invite } = await openCompany(browser);
    const email = await signUp(page, 'Omar');
    await invite({ email });

    await page.goto('/');
    await heading(page, 'You have an invitation');
    await page.getByRole('link', { name: /^Nasaq Software/ }).click();
    await heading(page, ENGLISH.join);
    await press(page, 'Decline');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Decline' }).click();
    await heading(page, 'Invitation declined');
    await press(page, 'Go to my home page');
    await heading(page, 'How do you want to start?');

    await page.goto((await readInvitationLink(email, 2)).link);
    await heading(page, 'This invitation was already answered');
    await page.reload();
    await heading(page, 'This invitation was already answered');
  });
});

test.describe('on a phone', () => {
  test.use({ locale: 'ar-SY', viewport: { width: 390, height: 720 } });

  test('long names and a long message stay inside the page', async ({ page, browser }) => {
    const long = 'نسق'.repeat(30);
    const { invite } = await openCompany(browser, { ...ARABIC, company: long });
    const email = await signUp(page, 'Omar', ARABIC);
    await invite({ email, message: `${'w'.repeat(200)}\nأهلًا عمر` });

    const fits = () => page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth');
    await page.goto('/start');
    await heading(page, 'لديك دعوة');
    expect(await fits()).toBe(true);
    await page.getByRole('main').getByRole('link').first().click();
    await heading(page, `دعوة للانضمام إلى ${long}`);
    expect(await fits()).toBe(true);
    await press(page, 'رفض');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('button', { name: 'رجوع' })).toBeFocused();
    expect(await fits()).toBe(true);
  });
});
