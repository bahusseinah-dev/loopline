import { expect, newEmailAddress, test } from './fixtures.ts';
import { ARABIC, ENGLISH, field, heading, openCompany, press, signUp } from './invitation-world.ts';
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

test.describe('the permission to invite', () => {
  test.use({ locale: 'en-US' });

  test('given and taken away, and the link that was sent still works', async ({
    page: omar,
    browser,
  }) => {
    const { page: sara, invite, companyId } = await openCompany(browser);
    const email = await signUp(omar, 'Omar');
    await invite({ email });
    await omar.goto((await readInvitationLink(email, 2)).link);
    await heading(omar, ENGLISH.join);
    await press(omar, ENGLISH.accept);
    await expect(omar).toHaveURL('/profile');
    for (const person of [sara, omar]) {
      if (person === sara) await person.goto('/profile');
      await person.getByRole('checkbox', { name: 'Backend' }).check();
      await press(person, ENGLISH.continue);
      await heading(person, ENGLISH.welcome);
      await person.goto(`/companies/${companyId}/members`);
      await heading(person, 'Members');
    }
    const inviting = omar.getByRole('link', { name: 'Invite a person' });
    await expect(omar.getByRole('table', { name: 'Members' })).toBeVisible();
    await expect(inviting).toHaveCount(0);

    const choose = async (text: string) => {
      await press(sara, 'Actions for Omar');
      await sara.getByRole('menuitem', { name: text }).click();
    };
    await choose('Allow inviting people');
    await expect(sara.getByText('Omar can now invite people')).toBeVisible();
    await expect(sara.getByRole('button', { name: 'Actions for Omar' })).toBeFocused();
    await expect(sara.getByRole('table', { name: 'Members' })).toContainText('Can invite people');

    await omar.reload();
    await inviting.click();
    const lina = newEmailAddress();
    await field(omar, 'Email').fill(lina);
    await press(omar, 'Send invitation');
    await expect(omar.locator(':focus')).toContainText(`Invitation sent to ${lina}.`);

    // Omar's page stays open.
    await choose('Stop allowing invitations');
    await expect(sara.getByText('Omar can no longer invite people.')).toBeVisible();
    await press(omar, `Resend the invitation to ${lina}`);
    await heading(omar, 'You cannot invite people to this company');

    const visitor = await (await browser.newContext({ locale: 'en-US' })).newPage();
    await visitor.goto((await readInvitationLink(lina)).link);
    await expect(visitor).toHaveURL('/sign-up');
    await expect(visitor.getByText(ENGLISH.box)).toBeVisible();
  });
});

const ROLES = [
  {
    ...ARABIC,
    members: 'الأعضاء',
    actions: (name: string) => `إجراءات ${name}`,
    promote: 'ترقية إلى مدير تنفيذي',
    promoteHim: 'ترقية',
    promoted: 'أصبح دور Omar الآن: مدير تنفيذي.',
    demote: 'تنزيل إلى موظف',
    demoteMe: 'تنزيل نفسي',
    demotedMe: 'دورك الآن: موظف.',
    onlyCeo: 'أنت المدير التنفيذي الوحيد',
    close: 'إغلاق',
    cancelledLink: 'أُلغيت هذه الدعوة',
  },
  {
    ...ENGLISH,
    members: 'Members',
    actions: (name: string) => `Actions for ${name}`,
    promote: 'Make CEO',
    promoteHim: 'Make CEO',
    promoted: 'Omar is now a CEO.',
    demote: 'Change to employee',
    demoteMe: 'Change myself',
    demotedMe: 'You are now an employee.',
    onlyCeo: 'You are the only CEO',
    close: 'Close',
    cancelledLink: 'This invitation was cancelled',
  },
];

for (const text of ROLES) {
  test.describe(`handing over a company, ${text.locale}`, () => {
    test.use({ locale: text.locale });

    test('promote Omar, then demote yourself, on a phone too', async ({ page: omar, browser }) => {
      const { page: sara, invite, companyId } = await openCompany(browser, text);
      const email = await signUp(omar, 'Omar', text);
      await invite({ email });
      await omar.goto((await readInvitationLink(email, 2)).link);
      await press(omar, text.accept);
      await expect(omar).toHaveURL('/profile');
      await omar.getByRole('checkbox', { name: 'Backend' }).check();
      await press(omar, text.continue);
      await heading(omar, text.welcome);
      const second = newEmailAddress();
      await invite({ email: second, role: 'ceo' });
      const { link } = await readInvitationLink(second);

      await sara.goto('/profile');
      await sara.getByRole('checkbox', { name: 'Backend' }).check();
      await press(sara, text.continue);
      await heading(sara, text.welcome);
      await sara.setViewportSize({ width: 390, height: 844 });
      await sara.goto(`/companies/${companyId}/members`);
      const question = sara.getByRole('alertdialog');
      const choose = async (name: string, item: string, answer: string) => {
        await press(sara, text.actions(name));
        await sara.getByRole('menuitem', { name: item }).click();
        await expect(question.getByRole('button').first()).toBeFocused();
        expect(
          await sara.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth'),
        ).toBe(true);
        await question.getByRole('button', { name: answer, exact: true }).click();
      };

      await choose('Sara', text.demote, text.demoteMe);
      await expect(question).toContainText(text.onlyCeo);
      await expect(question.getByRole('button', { name: text.close })).toBeFocused();
      await press(sara, text.close);
      await expect(sara.getByRole('button', { name: text.actions('Sara') })).toBeFocused();

      await choose('Omar', text.promote, text.promoteHim);
      await expect(sara.getByText(text.promoted)).toBeVisible();
      await expect(sara.getByRole('button', { name: text.actions('Omar') })).toBeFocused();

      await choose('Sara', text.demote, text.demoteMe);
      await expect(sara.locator(':focus')).toContainText(text.demotedMe);
      await expect(sara.getByRole('button', { name: text.actions('Omar') })).toHaveCount(0);

      // What Sara sent for the role of a CEO is over, and Omar can do everything now.
      const visitor = await (await browser.newContext({ locale: text.locale })).newPage();
      await visitor.goto(link);
      await heading(visitor, text.cancelledLink);
      await omar.goto(`/companies/${companyId}/members`);
      await expect(omar.getByRole('button', { name: text.actions('Sara') })).toBeVisible();
    });
  });
}

const ENDINGS = [
  {
    ...ARABIC,
    actions: 'إجراءات Omar',
    end: 'إنهاء العضوية',
    ended: 'انتهت عضوية Omar.',
    staysValid: 'تبقى الدعوات التي أرسلها هذا الشخص بدور موظف صالحة',
    allow: 'السماح بدعوة أشخاص',
    former: 'أعضاء سابقون',
    members: 'الأعضاء',
    notAMember: 'لست عضوًا في هذه الشركة',
    goHome: 'الانتقال إلى صفحتي الرئيسية',
  },
  {
    ...ENGLISH,
    actions: 'Actions for Omar',
    end: 'End membership',
    ended: "Omar's membership has ended.",
    staysValid: 'Employee invitations they sent stay valid.',
    allow: 'Allow inviting people',
    former: 'Former members',
    members: 'Members',
    notAMember: 'You are not a member of this company',
    goHome: 'Go to my home page',
  },
];

for (const text of ENDINGS) {
  test.describe(`ending a membership, ${text.locale}`, () => {
    test.use({ locale: text.locale });

    test('Omar loses the access with his page open, and comes back with a new invitation', async ({
      page: omar,
      browser,
    }) => {
      const { page: sara, invite, companyId } = await openCompany(browser, text);
      const email = await signUp(omar, 'Omar', text);
      await invite({ email });
      await omar.goto((await readInvitationLink(email, 2)).link);
      await press(omar, text.accept);
      await expect(omar).toHaveURL('/profile');
      for (const person of [omar, sara]) {
        if (person === sara) await sara.goto('/profile');
        await person.getByRole('checkbox', { name: 'Backend' }).check();
        await press(person, text.continue);
        await heading(person, text.welcome);
      }
      await sara.setViewportSize({ width: 390, height: 844 });
      await sara.goto(`/companies/${companyId}/members`);
      const choose = async (item: string) => {
        await press(sara, text.actions);
        await sara.getByRole('menuitem', { name: item }).click();
      };
      await choose(text.allow);
      await expect(sara.getByRole('status')).toContainText('Omar');

      await choose(text.end);
      const question = sara.getByRole('alertdialog');
      await expect(question).toContainText(text.staysValid);
      expect(
        await sara.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth'),
      ).toBe(true);
      await question.getByRole('button', { name: text.end }).click();
      await expect(sara.locator(':focus')).toContainText(text.ended);
      await expect(sara.getByRole('list', { name: text.former })).toContainText(email);

      // Omar's page was open all the time. His next click asks the server.
      await omar.getByRole('navigation').getByRole('link', { name: text.members }).click();
      await heading(omar, text.notAMember);
      await press(omar, text.goHome);
      await expect(omar).toHaveURL('/start');

      await invite({ email });
      await omar.goto((await readInvitationLink(email, 3)).link);
      await press(omar, text.accept);
      await heading(omar, text.welcome);
      await sara.reload();
      await expect(sara.getByRole('list', { name: text.members })).toContainText(email);
      await expect(sara.getByText(text.former)).toHaveCount(0);
    });
  });
}

const LEAVINGS = [
  {
    ...ARABIC,
    leave: 'مغادرة الشركة',
    lastCeo: 'أنت المدير التنفيذي الوحيد',
    goToMembers: 'الانتقال إلى الأعضاء',
    actions: (name: string) => `إجراءات ${name}`,
    promote: 'ترقية إلى مدير تنفيذي',
    confirmPromote: 'ترقية',
    left: /^غادرت .+\.$/,
    start: 'كيف تريد أن تبدأ؟',
    notAMember: 'لست عضوًا في هذه الشركة',
  },
  {
    ...ENGLISH,
    leave: 'Leave the company',
    lastCeo: 'You are the only CEO',
    goToMembers: 'Go to members',
    actions: (name: string) => `Actions for ${name}`,
    promote: 'Make CEO',
    confirmPromote: 'Make CEO',
    left: /^You left .+\.$/,
    start: 'How do you want to start?',
    notAMember: 'You are not a member of this company',
  },
];

for (const text of LEAVINGS) {
  test.describe(`leaving, ${text.locale}`, () => {
    test.use({ locale: text.locale });

    test('the only CEO promotes Omar first, and then leaves, on a phone', async ({
      page: omar,
      browser,
    }) => {
      const { page: sara, invite, companyId } = await openCompany(browser, text);
      const email = await signUp(omar, 'Omar', text);
      await invite({ email });
      await omar.goto((await readInvitationLink(email, 2)).link);
      await press(omar, text.accept);
      await expect(omar).toHaveURL('/profile');
      await sara.goto('/profile');
      await sara.getByRole('checkbox', { name: 'Backend' }).check();
      await press(sara, text.continue);
      await heading(sara, text.welcome);

      await sara.setViewportSize({ width: 390, height: 844 });
      await sara.goto(`/companies/${companyId}/profile`);
      const question = sara.getByRole('alertdialog');
      const confirm = (name: string) => question.getByRole('button', { name }).click();
      await press(sara, text.leave);
      await confirm(text.leave);
      await expect(question).toContainText(text.lastCeo);
      await confirm(text.goToMembers);
      await expect(sara).toHaveURL(`/companies/${companyId}/members`);

      await press(sara, text.actions('Omar'));
      await sara.getByRole('menuitem', { name: text.promote }).click();
      await confirm(text.confirmPromote);
      await expect(question).toHaveCount(0);

      await press(sara, text.actions('Sara'));
      await sara.getByRole('menuitem', { name: text.leave }).click();
      expect(
        await sara.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth'),
      ).toBe(true);
      await confirm(text.leave);
      await expect(sara).toHaveURL('/start');
      await heading(sara, text.start);
      await expect(sara.locator(':focus')).toHaveText(text.left);
      await sara.reload();
      await heading(sara, text.start);
      await expect(sara.getByText(text.left)).toHaveCount(0);

      await sara.goto(`/companies/${companyId}/members`);
      await heading(sara, text.notAMember);
    });
  });
}
