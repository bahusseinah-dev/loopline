import { expect, test } from './fixtures.ts';
import { ARABIC, ENGLISH, heading, openCompany, press, signUp } from './invitation-world.ts';
import { readInvitationLink } from './mailpit.ts';

// Every state and text is proven by the page tests, and who sees what by the server tests. Here:
// two people on the real server, and the widths that only a real browser has.

const LANGUAGES = [
  {
    ...ARABIC,
    members: 'الأعضاء',
    invitations: 'الدعوات',
    everyone: 'كل من يعمل في نسق للبرمجيات.',
    you: '(أنت)',
    noProfile: 'لم يكمل الملف الشخصي',
    ceo: 'مدير تنفيذي',
    openMenu: 'فتح القائمة',
  },
  {
    ...ENGLISH,
    members: 'Members',
    invitations: 'Invitations',
    everyone: 'Everyone who works at Nasaq Software.',
    you: '(you)',
    noProfile: 'Profile not completed',
    ceo: 'CEO',
    openMenu: 'Open menu',
  },
];

for (const text of LANGUAGES) {
  test.describe(text.locale, () => {
    test.use({ locale: text.locale });

    test('a new member is in the list of both, and it fits a phone', async ({ page, browser }) => {
      const { page: sara, invite } = await openCompany(browser, text);
      const email = await signUp(page, 'Omar', text);
      await invite({ email });
      await page.goto((await readInvitationLink(email, 2)).link);
      await heading(page, text.join);
      await press(page, text.accept);
      await expect(page).toHaveURL('/profile');

      // Omar has not saved his profile yet.
      await sara.goto('/profile');
      await sara.getByRole('checkbox', { name: 'Full-stack' }).check();
      await press(sara, text.continue);
      await heading(sara, text.welcome);
      await sara.getByRole('navigation').getByRole('link', { name: text.members }).click();
      await heading(sara, text.members);
      const rows = sara.getByRole('table', { name: text.members }).getByRole('row');
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(1)).toContainText(text.you);
      await expect(rows.nth(1)).toContainText('Full-stack');
      await expect(rows.nth(2)).toContainText(email);
      await expect(rows.nth(2)).toContainText(text.noProfile);
      await expect(
        sara.getByRole('main').getByRole('link', { name: text.invitations }),
      ).toHaveCount(1);

      await page.getByRole('checkbox', { name: 'Mobile' }).check();
      await press(page, text.continue);
      await heading(page, text.welcome);
      await page.setViewportSize({ width: 390, height: 844 });
      await press(page, text.openMenu);
      await page.getByRole('dialog').getByRole('link', { name: text.members }).click();
      await heading(page, text.members);
      await expect(page.getByText(text.everyone)).toBeVisible();
      await expect(page.getByRole('main').getByRole('link')).toHaveCount(0);
      const cards = page.getByRole('main').getByRole('listitem');
      await expect(cards).toHaveCount(2);
      await expect(cards.first()).toContainText(text.ceo);
      await expect(cards.last()).toContainText(text.you);
      await expect(cards.last()).toContainText('Mobile');
      // The table is for a wide screen only, also for a screen reader.
      await expect(page.getByRole('table')).toHaveCount(0);
      expect(
        await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth'),
      ).toBe(true);
      await expect(page.locator('html')).toHaveAttribute('dir', text.dir);
    });
  });
}
