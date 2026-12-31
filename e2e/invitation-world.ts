import type { Browser, Page } from '@playwright/test';
import { expect, newEmailAddress } from './fixtures.ts';
import { readCodeEmail } from './mailpit.ts';

// What the browser tests of invitations share: two languages, a person, and a company.

export const PASSWORD = 'camel under the moon';
export const ARABIC = {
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
export const ENGLISH: typeof ARABIC = {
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

export const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
export const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();
export const heading = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();

export async function signUp(page: Page, name: string, text = ENGLISH): Promise<string> {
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

/** Sara, in a browser of her own, with a company. `invite` sends what the page for inviting sends. */
export async function openCompany(browser: Browser, text = ENGLISH) {
  const context = await browser.newContext({ locale: text.locale });
  const page = await context.newPage();
  await signUp(page, 'Sara', text);
  const { company } = (await send(page, '/api/companies', { name: text.company })) as {
    company: { id: string };
  };
  return {
    page,
    companyId: company.id,
    invite: ({ role = 'employee', ...rest }: NewInvitation) =>
      send(page, '/api/invitations', { role, ...rest }, company.id),
  };
}
