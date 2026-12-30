import type { Page } from '@playwright/test';
import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail } from './mailpit.ts';

// Every rule of the checkboxes and every error is proven by the page and server tests. Here: a
// real save that is still there after a reload, and two people in one browser.

const PASSWORD = 'camel under the moon';

/** Signs up as a new person, and returns their email. */
async function signUp(page: Page, name: string): Promise<string> {
  const email = newEmailAddress();
  await page.goto('/sign-up');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await readCodeEmail(email)).code);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL('/start');
  return email;
}

async function openProfile(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Profile' }).click();
  await expect(page).toHaveURL('/profile');
}

test.use({ locale: 'en-US' });

test('Full-stack is saved and still there after a reload', async ({ page }) => {
  await signUp(page, 'Sara');
  await openProfile(page);

  const box = (name: string) => page.getByRole('checkbox', { name });
  await expect(box('Full-stack')).not.toBeChecked();
  await box('Backend').check();
  await expect(box('Full-stack')).toBeChecked({ indeterminate: true });
  await box('Full-stack').click();
  await page.getByLabel('Name', { exact: true }).fill('Zain');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL('/start');
  await expect(page.getByRole('button', { name: 'Account menu' })).toHaveText('Z');

  await openProfile(page);
  await page.reload();
  for (const name of ['Full-stack', 'Frontend', 'Backend']) await expect(box(name)).toBeChecked();
  for (const name of ['Database', 'Mobile', "I don't code"]) {
    await expect(box(name)).not.toBeChecked();
  }
  await expect(page.getByTestId('full-stack-badge')).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Zain');

  await box("I don't code").check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.reload();
  await expect(box("I don't code")).toBeChecked();
  await expect(box('Frontend')).not.toBeChecked();
});

test('a form of Sara is not saved for Omar, who signed in from another tab', async ({
  page,
  context,
}) => {
  // Omar was here before, so this browser needs no code from him. His tab waits at the sign-in page.
  const otherTab = await context.newPage();
  const omar = await signUp(otherTab, 'Omar');
  await otherTab.getByRole('button', { name: 'Account menu' }).click();
  await otherTab.getByRole('menuitem', { name: 'Sign out' }).click();
  await otherTab.getByLabel('Email', { exact: true }).fill(omar);
  await otherTab.getByLabel('Password', { exact: true }).fill(PASSWORD);

  await signUp(page, 'Sara');
  await openProfile(page);
  await page.getByLabel('Name', { exact: true }).fill('Sara typed this');
  await page.getByRole('checkbox', { name: 'Mobile' }).check();

  await otherTab.getByRole('button', { name: 'Sign in' }).click();
  await expect(otherTab.getByRole('button', { name: 'Account menu' })).toHaveText('O');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toContainText('This is now the profile of Omar.');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Omar');

  // Asks the server again.
  await page.reload();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Omar');
  await expect(page.getByRole('checkbox', { name: 'Mobile' })).not.toBeChecked();
});
