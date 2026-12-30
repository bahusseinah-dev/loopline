import type { HealthResponse, UserResponse } from '@loopline/shared';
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

/** The answers of /health. Who is signed in is always Sara: features/accounts tests the rest. */
const fetchMock = vi.fn<() => Promise<Response>>();

function answer(body: HealthResponse, status = 200) {
  return Promise.resolve(Response.json(body, { status }));
}

async function openApp({ path = '/', browser = ['en-US'] } = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(browser);
  render(
    <App
      i18n={createI18n()}
      queryClient={createQueryClient()}
      router={createMemoryRouter(routes, { initialEntries: [path] })}
    />,
  );
  // The home page waits for the answer about the user.
  await screen.findByRole('heading', { level: 1 });
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => answer({ status: 'ok', database: 'ok' }));
  vi.stubGlobal('fetch', (path: string) =>
    path === '/api/auth/me' ? Promise.resolve(Response.json({ user: USER })) : fetchMock(),
  );
});

describe('language', () => {
  it('the switch changes the text, lang and dir, and back again', async () => {
    const user = userEvent.setup();
    await openApp();
    const html = document.documentElement;

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome to Loopline');
    expect([html.lang, html.dir]).toEqual(['en', 'ltr']);

    await user.click(screen.getByRole('button', { name: 'العربية' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('مرحبًا بك في Loopline');
    expect([html.lang, html.dir]).toEqual(['ar', 'rtl']);

    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome to Loopline');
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
    expect((await screen.findByText('Welcome to Loopline')).tagName).toBe('H1');
  });
});

describe('server status', () => {
  const status = () => screen.getByRole('status').textContent;

  it('shows loading, then running', async () => {
    let finish: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openApp();

    expect(status()).toBe('Checking the server…');
    finish(await answer({ status: 'ok', database: 'ok' }));
    await waitFor(() => {
      expect(status()).toBe('The server is running.');
    });
  });

  it('tells a database problem apart from a server problem', async () => {
    fetchMock.mockImplementation(() => answer({ status: 'error', database: 'error' }, 503));
    await openApp();

    await waitFor(() => {
      expect(status()).toBe('The server is running, but it cannot reach the database.');
    });
  });

  it.each([
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the empty 500 of the Vite proxy', () => Promise.resolve(new Response('', { status: 500 }))],
  ])('shows an error on %s, and recovers with the button', async (_name, failure) => {
    fetchMock.mockImplementationOnce(failure);
    await openApp();
    await waitFor(() => {
      expect(status()).toBe('The server cannot be reached.');
    });

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

    await waitFor(() => {
      expect(status()).toBe('The server is running.');
    });
  });
});
