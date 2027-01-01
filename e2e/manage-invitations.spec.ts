import { randomUUID } from 'node:crypto';
import { expect, newEmailAddress, test } from './fixtures.ts';
import {
  ARABIC,
  ENGLISH,
  field,
  heading,
  openCompany,
  PASSWORD,
  press,
} from './invitation-world.ts';
import { readCodeEmail, readInvitationLink } from './mailpit.ts';

// Every row, state and error is proven by the page and server tests. Here: the pages with the
// real server, the real emails and the links in them. Not here: an employee who may invite,
// because no page can give the permission yet, and an email that fails.

const LANGUAGES = [
  {
    ...ARABIC,
    menu: 'الأعضاء',
    tab: 'الدعوات',
    inviteTitle: 'دعوة شخص',
    message: 'رسالة (اختياري)',
    send: 'إرسال الدعوة',
    sent: 'أُرسلت الدعوة إلى',
    left: 'تنتهي بعد 7 أيام',
    leftForInvited: '7 أيام أخرى',
    past: 'دعوات سابقة',
    accepted: 'مقبولة',
  },
  {
    ...ENGLISH,
    menu: 'Members',
    tab: 'Invitations',
    inviteTitle: 'Invite a person',
    message: 'Message (optional)',
    send: 'Send invitation',
    sent: 'Invitation sent to',
    left: 'Expires in 7 days',
    leftForInvited: '7 more days',
    past: 'Past invitations',
    accepted: 'Accepted',
  },
];

for (const text of LANGUAGES) {
  test.describe(text.locale, () => {
    test.use({ locale: text.locale });

    test('invites on the page, and sees that the person accepted', async ({ page, browser }) => {
      const { page: sara, companyId } = await openCompany(browser, text);
      const email = newEmailAddress();
      // Sara has not saved her profile, which comes before the pages of the company.
      await sara.goto('/profile');
      await sara.getByRole('checkbox', { name: 'Backend' }).check();
      await press(sara, text.continue);
      await heading(sara, text.welcome);
      await sara.getByRole('main').getByRole('link', { name: text.inviteTitle }).click();
      await heading(sara, text.inviteTitle);
      await expect(sara).toHaveURL(`/companies/${companyId}/members/invite`);
      await field(sara, text.email).fill(email);
      await field(sara, text.message).fill('Hi Omar,\nwelcome');
      await press(sara, text.send);
      await heading(sara, text.menu);
      await expect(sara.locator(':focus')).toContainText(`${text.sent} ${email}`);
      const row = sara.getByRole('row').filter({ hasText: email });
      await expect(row).toContainText(text.left);
      await sara.goBack();
      await heading(sara, text.welcome);

      await page.goto((await readInvitationLink(email)).link);
      await field(page, text.name).fill('Omar');
      await field(page, text.password).fill(PASSWORD);
      await press(page, text.signUp);
      await field(page, text.code).fill((await readCodeEmail(email, 2)).code);
      await press(page, text.confirm);
      await heading(page, text.join);
      await expect(page.getByText('Hi Omar,')).toBeVisible();
      await expect(page.getByText(text.leftForInvited)).toBeVisible();
      await press(page, text.accept);
      await expect(page).toHaveURL('/profile');

      await sara.getByRole('navigation').getByRole('link', { name: text.menu }).click();
      await sara.getByRole('main').getByRole('link', { name: text.tab }).click();
      const past = sara.getByRole('table', { name: text.past });
      await expect(past.getByRole('row').filter({ hasText: email })).toContainText(text.accepted);
      // The message of the first visit did not come back.
      await expect(sara.getByText(text.sent)).toHaveCount(0);
    });
  });
}

test.describe('en-US', () => {
  test.use({ locale: 'en-US' });

  /** Sara, on the list, with one invitation. */
  async function openList(browser: Parameters<typeof openCompany>[0]) {
    const { page: sara, invite, companyId } = await openCompany(browser);
    const email = newEmailAddress();
    await invite({ email });
    await sara.goto('/profile');
    await sara.getByRole('checkbox', { name: 'Backend' }).check();
    await press(sara, 'Continue');
    await heading(sara, ENGLISH.welcome);
    await sara.goto(`/companies/${companyId}/members/invitations`);
    return { sara, email, link: (await readInvitationLink(email)).link };
  }

  test('sends again: the old link is dead, and the new one works', async ({ page, browser }) => {
    const { sara, email, link } = await openList(browser);
    await press(sara, `Resend the invitation to ${email}`);
    await expect(sara.locator(':focus')).toContainText(`A new link was sent to ${email}.`);
    await page.goto(link);
    await heading(page, 'This invitation link does not work');
    await page.goto((await readInvitationLink(email, 2)).link);
    await expect(page).toHaveURL('/sign-up');
    await expect(page.getByText(ENGLISH.box)).toBeVisible();
  });

  test('cancels after the question, and the link says so', async ({ page, browser }) => {
    const { sara, email, link } = await openList(browser);
    const cancel = sara.getByRole('button', { name: `Cancel the invitation to ${email}` });
    await cancel.click();
    const question = sara.getByRole('alertdialog');
    await expect(question.getByRole('button', { name: 'Go back' })).toBeFocused();
    await sara.keyboard.press('Escape');
    await expect(cancel).toBeFocused();
    await cancel.click();
    await question.getByRole('button', { name: 'Cancel invitation' }).click();
    await expect(sara.locator(':focus')).toContainText(`Invitation to ${email} cancelled.`);
    await expect(sara.getByRole('table', { name: 'Past invitations' })).toContainText('Cancelled');
    await page.goto(link);
    await heading(page, 'This invitation was cancelled');
  });
});

test.describe('on a phone', () => {
  test('a very long email stays inside the page', async ({ browser }) => {
    const { page, companyId } = await openCompany(browser, ARABIC);
    await page.setViewportSize({ width: 390, height: 720 });
    await page.goto('/profile');
    await page.getByRole('checkbox', { name: 'Backend' }).check();
    await press(page, ARABIC.continue);
    await heading(page, ARABIC.welcome);
    const fits = () => page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth');

    // Through the menu of a phone.
    await press(page, 'فتح القائمة');
    await page.getByRole('dialog').getByRole('link', { name: 'الأعضاء' }).click();
    await heading(page, 'الأعضاء');
    await page.getByRole('main').getByRole('link', { name: 'الدعوات' }).click();
    await page.getByRole('main').getByRole('link', { name: 'دعوة شخص' }).click();
    const email = `${randomUUID()}${'w'.repeat(20)}@${'w'.repeat(60)}.example.com`;
    await field(page, ARABIC.email).fill(email);
    expect(await fits()).toBe(true);
    await press(page, 'إرسال الدعوة');
    await expect(page).toHaveURL(`/companies/${companyId}/members/invitations`);
    await expect(page.locator(':focus')).toContainText('أُرسلت الدعوة إلى');
    // Cards here, and the table is hidden.
    await expect(page.getByRole('main').getByRole('listitem')).toContainText(email);
    await expect(page.getByRole('table')).toHaveCount(0);
    expect(await fits()).toBe(true);
    await press(page, `إلغاء الدعوة المرسلة إلى ${email}`);
    await expect(page.getByRole('alertdialog')).toBeVisible();
    expect(await fits()).toBe(true);
  });
});
