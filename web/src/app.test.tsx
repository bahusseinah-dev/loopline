import type { UserResponse } from '@loopline/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app.tsx';
import { createQueryClient } from './features/accounts/create-query-client.ts';
import { createI18n } from './i18n/index.ts';
import { routes } from './router.tsx';

const USER: UserResponse['user'] = {
  id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea',
  name: 'Sara',
  email: 'sara@example.com',
  locale: 'en',
  profileCompleted: false,
  companyId: null,
};

async function openApp({ path = '/', browser = ['en-US'] } = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(browser);
  render(
    <App
      i18n={createI18n()}
      queryClient={createQueryClient()}
      router={createMemoryRouter(routes, { initialEntries: [path] })}
    />,
  );
  // The page waits for the answer about the user.
  await screen.findByRole('heading', { level: 1 });
}

beforeEach(() => {
  // Who is signed in is always Sara, who has no company: features/ tests the rest.
  vi.stubGlobal('fetch', (path: string) => {
    if (path !== '/api/auth/me') throw new Error(`unexpected request to ${path}`);
    return Promise.resolve(Response.json({ user: USER }));
  });
});

describe('language', () => {
  it('the switch changes the text, lang and dir, and back again', async () => {
    const user = userEvent.setup();
    await openApp();
    const html = document.documentElement;

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('How do you want to start?');
    expect([html.lang, html.dir]).toEqual(['en', 'ltr']);

    await user.click(screen.getByRole('button', { name: 'العربية' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('كيف تريد أن تبدأ؟');
    expect([html.lang, html.dir]).toEqual(['ar', 'rtl']);

    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('How do you want to start?');
    expect([html.lang, html.dir]).toEqual(['en', 'ltr']);
  });

  it('starts in the language of the browser', async () => {
    await openApp({ browser: ['ar-SY'] });

    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByRole('button', { name: 'English' })).toBeTruthy();
  });

  it('remembers the choice after a reload, whatever the browser prefers', async () => {
    await openApp();
    await userEvent.click(screen.getByRole('button', { name: 'العربية' }));

    cleanup();
    await openApp();

    expect(document.documentElement.lang).toBe('ar');
  });
});

describe('keyboard', () => {
  it('reaches skip link, product name and switch in order, and Enter switches', async () => {
    const user = userEvent.setup();
    await openApp();

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Skip to content' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Loopline' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'العربية' }));

    await user.keyboard('{Enter}');
    expect(document.documentElement.lang).toBe('ar');
  });
});

describe('pages', () => {
  it('an unknown address shows the not-found page, with a way home', async () => {
    await openApp({ path: '/no/such/page' });

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Page not found');
    await waitFor(() => {
      expect(document.title).toBe('Page not found · Loopline');
    });

    await userEvent.click(screen.getByRole('link', { name: 'Back to the home page' }));
    expect((await screen.findByText('How do you want to start?')).tagName).toBe('H1');
  });
});
