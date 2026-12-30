import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail } from './mailpit.ts';

// The goal of sprint 1, as one person lives it: sign up, confirm the email, create a company and
// come back later. Every rule and every error on the way is proven by the page and server tests.

const PASSWORD = 'camel under the moon';

const LANGUAGES = [
  {
    locale: 'ar-SY',
    dir: 'rtl',
    name: 'الاسم',
    email: 'الإيميل',
    password: 'كلمة المرور',
    signUp: 'إنشاء الحساب',
    code: 'الرمز',
    confirm: 'تأكيد',
    choice: 'كيف تريد أن تبدأ؟',
    createLink: /^أنشئ شركة/,
    companyName: 'اسم الشركة',
    create: 'إنشاء الشركة',
    company: 'نسق للبرمجيات',
    profile: 'الملف الشخصي',
    continue: 'متابعة',
    save: 'حفظ',
    welcome: 'أهلًا بك في نسق للبرمجيات',
    ceo: 'شركتك جاهزة، وأنت مديرها التنفيذي.',
    menu: 'قائمة الحساب',
    signOut: 'تسجيل الخروج',
    signIn: 'تسجيل الدخول',
  },
  {
    locale: 'en-US',
    dir: 'ltr',
    name: 'Name',
    email: 'Email',
    password: 'Password',
    signUp: 'Create account',
    code: 'Code',
    confirm: 'Confirm',
    choice: 'How do you want to start?',
    createLink: /^Create a company/,
    companyName: 'Company name',
    create: 'Create company',
    company: 'Nasaq Software',
    profile: 'Profile',
    continue: 'Continue',
    save: 'Save',
    welcome: 'Welcome to Nasaq Software',
    ceo: 'Your company is ready, and you are its CEO.',
    menu: 'Account menu',
    signOut: 'Sign out',
    signIn: 'Sign in',
  },
];

for (const text of LANGUAGES) {
  test.describe(text.locale, () => {
    test.use({ locale: text.locale });

    test('a new person signs up, creates a company, and finds it again', async ({
      page,
      context,
    }) => {
      const email = newEmailAddress();
      const field = (label: string) => page.getByLabel(label, { exact: true });
      const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
      const signIn = async () => {
        await field(text.email).fill(email);
        await field(text.password).fill(PASSWORD);
        await press(text.signIn);
      };

      // Starts at the address of the site, as a new person does.
      await page.goto('/');
      await expect(page).toHaveURL('/sign-in');
      await page.goto('/sign-up');
      await field(text.name).fill('Sara');
      await field(text.email).fill(email);
      await field(text.password).fill(PASSWORD);
      await press(text.signUp);
      await field(text.code).fill((await readCodeEmail(email)).code);
      await press(text.confirm);

      await expect(page).toHaveURL('/start');
      await expect(page.getByRole('heading', { name: text.choice })).toBeVisible();
      await page.getByRole('link', { name: text.createLink }).click();
      await expect(page).toHaveURL('/companies/new');
      await field(text.companyName).fill(text.company);
      await press(text.create);

      await expect(page).toHaveURL('/profile');
      await page.getByRole('checkbox', { name: 'Backend' }).check();
      await press(text.continue);

      const welcome = page.getByRole('heading', { level: 1, name: text.welcome });
      await expect(welcome).toBeVisible();
      await expect(page.getByText(text.ceo)).toBeVisible();
      await expect(page).toHaveURL(/\/companies\/[0-9a-f-]{36}$/);
      const companyUrl = page.url();

      // Really mirrored: the sidebar is on the side where reading starts.
      await expect(page.locator('html')).toHaveAttribute('dir', text.dir);
      const sidebar = page.getByRole('navigation');
      const [side, title] = [await sidebar.boundingBox(), await welcome.boundingBox()];
      if (side === null || title === null) throw new Error('the welcome page is not visible');
      expect(side.x > title.x).toBe(text.dir === 'rtl');

      await page.reload();
      await expect(welcome).toBeVisible();

      await press(text.menu);
      await page.getByRole('menuitem', { name: text.signOut }).click();
      await expect(page).toHaveURL('/sign-in');
      await signIn();
      await expect(welcome).toBeVisible();
      await expect(page).toHaveURL(companyUrl);

      // Without a session, a link to another page of the company still leads there in the end.
      await context.clearCookies({ name: 'loopline_session' });
      await page.goto(`${companyUrl}/profile`);
      await expect(page).toHaveURL('/sign-in');
      await signIn();
      await expect(page).toHaveURL(`${companyUrl}/profile`);
      await expect(page.getByRole('button', { name: text.save, exact: true })).toBeVisible();
      await expect(page.getByRole('checkbox', { name: 'Backend' })).toBeChecked();
    });
  });
}
