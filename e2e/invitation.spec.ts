import type { Browser, Page } from '@playwright/test';
import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail, readInvitationLink } from './mailpit.ts';

// Every state of the link, and every error, is proven by the page and server tests. Here: the
// real email, the real cookies, and the storage and history of a real browser.

const PASSWORD = 'camel under the moon';
const ARABIC = {
  locale: 'ar-SY',
  dir: 'rtl',
  name: 'الاسم',
  email: 'الإيميل',
  password: 'كلمة المرور',
  signUp: 'إنشاء الحساب',
  signIn: 'تسجيل الدخول',
  code: 'الرمز',
  confirm: 'تأكيد',
  box: 'وصلتك دعوة للانضمام إلى نسق للبرمجيات.',
  company: 'نسق للبرمجيات',
  join: 'دعوة للانضمام إلى نسق للبرمجيات',
  accept: 'قبول الدعوة',
  continue: 'متابعة',
  welcome: 'أهلًا بك في نسق للبرمجيات',
  employee: 'أنت عضو في هذه الشركة.',
  subject: 'دعوة للانضمام إلى نسق للبرمجيات',
};
const ENGLISH: typeof ARABIC = {
  locale: 'en-US',
  dir: 'ltr',
  name: 'Name',
  email: 'Email',
  password: 'Password',
  signUp: 'Create account',
  signIn: 'Sign in',
  code: 'Code',
  confirm: 'Confirm',
  box: 'You are invited to join Nasaq Software.',
  company: 'Nasaq Software',
  join: 'Join Nasaq Software',
  accept: 'Accept',
  continue: 'Continue',
  welcome: 'Welcome to Nasaq Software',
  employee: 'You are a member of this company.',
  subject: 'Invitation to join Nasaq Software',
};

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const heading = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();

async function signUp(page: Page, name: string, text = ENGLISH): Promise<string> {
  const email = newEmailAddress();
  await page.goto('/sign-up');
  await field(page, text.name).fill(name);
  await field(page, text.email).fill(email);
  await field(page, text.password).fill(PASSWORD);
  await press(page, text.signUp);
  await field(page, text.code).fill((await readCodeEmail(email)).code);
  await press(page, text.confirm);
  await expect(page).toHaveURL('/start');
  return email;
}

/** Sends a request as the open page does, with the cookies of its browser. */
function send(page: Page, path: string, body: unknown, companyId?: string) {
  return page.evaluate(
    async ([address, json, company]) => {
      const { user } = (await (await fetch('/api/auth/me')).json()) as { user: { id: string } };
      const response = await fetch(address, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Id': user.id,
          ...(company !== undefined && { 'X-Company-Id': company }),
        },
        body: json,
      });
      if (!response.ok) throw new Error(`${address} answered ${String(response.status)}`);
      return response.json();
    },
    [path, JSON.stringify(body), companyId] as const,
  );
}

type NewInvitation = { email: string; role?: 'ceo' | 'employee'; message?: string };

/** Sara, in a browser of her own, with a company. The page for inviting comes with task 27. */
async function openCompany(browser: Browser, text = ENGLISH) {
  const context = await browser.newContext({ locale: text.locale });
  const page = await context.newPage();
  await signUp(page, 'Sara', text);
  const { company } = (await send(page, '/api/companies', { name: text.company })) as {
    company: { id: string };
  };
  return {
    page,
    invite: ({ role = 'employee', ...rest }: NewInvitation) =>
      send(page, '/api/invitations', { role, ...rest }, company.id),
  };
}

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
