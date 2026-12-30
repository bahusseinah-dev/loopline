import type { Page } from '@playwright/test';
import { expect, newEmailAddress, test } from './fixtures.ts';
import { readCodeEmail } from './mailpit.ts';

// Every rule of the pages, and saving inside a company, is proven by the page tests. Here: the
// real server, with one person in two companies.

const PASSWORD = 'camel under the moon';

test.use({ locale: 'en-US' });

async function createCompany(page: Page, name: string) {
  await page.goto('/companies/new');
  await page.getByLabel('Company name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Create company' }).click();
}

test('two tabs with two companies: each one keeps its own', async ({ page, context }) => {
  const email = newEmailAddress();
  await page.goto('/sign-up');
  await page.getByLabel('Name', { exact: true }).fill('Sara');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Code', { exact: true }).fill((await readCodeEmail(email)).code);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL('/start');

  await createCompany(page, 'Nasaq');
  await expect(page).toHaveURL('/profile');
  await page.getByRole('checkbox', { name: 'Backend' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to Nasaq' })).toBeVisible();
  const addressOfNasaq = page.url();

  const otherTab = await context.newPage();
  await createCompany(otherTab, 'Other');
  await expect(otherTab.getByRole('heading', { name: 'Welcome to Other' })).toBeVisible();
  expect(otherTab.url()).not.toBe(addressOfNasaq);

  // What the first tab says in every request about its company, also after a reload.
  const sent: (string | null)[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/company') {
      sent.push(request.headers()['x-company-id'] ?? null);
    }
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome to Nasaq' })).toBeVisible();
  const sidebar = page.getByRole('navigation');
  await sidebar.getByRole('link', { name: 'Profile' }).click();
  await expect(page).toHaveURL(`${addressOfNasaq}/profile`);
  await expect(page.getByRole('checkbox', { name: 'Backend' })).toBeChecked();
  await sidebar.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to Nasaq' })).toBeVisible();
  await expect(page.getByText('Other')).toHaveCount(0);
  expect(sent.length).toBeGreaterThan(0);
  expect(new Set(sent)).toEqual(new Set([addressOfNasaq.split('/').at(-1)]));

  // The one that was created last opens first.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to Other' })).toBeVisible();
});
