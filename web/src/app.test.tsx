import type { HealthResponse } from '@loopline/shared';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app.tsx';
import { createI18n } from './i18n/index.ts';
import { routes } from './router.tsx';

const fetchMock = vi.fn<typeof fetch>();

function answer(body: HealthResponse, status = 200) {
  return Promise.resolve(Response.json(body, { status }));
}

function openApp({ path = '/', browser = ['en-US'] } = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(browser);
  render(
    <App
      i18n={createI18n()}
      queryClient={new QueryClient()}
      router={createMemoryRouter(routes, { initialEntries: [path] })}
    />,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => answer({ status: 'ok', database: 'ok' }));
  vi.stubGlobal('fetch', fetchMock);
});

describe('language', () => {
  it('the switch changes the text, lang and dir, and back again', async () => {
    const user = userEvent.setup();
    openApp();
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

  it('starts in the language of the browser', () => {
    openApp({ browser: ['ar-SY'] });

    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByRole('button', { name: 'English' })).toBeTruthy();
  });

  it('remembers the choice after a reload, whatever the browser prefers', async () => {
    openApp();
    await userEvent.click(screen.getByRole('button', { name: 'العربية' }));

    cleanup();
    openApp();

    expect(document.documentElement.lang).toBe('ar');
  });
});

describe('keyboard', () => {
  it('reaches skip link, product name and switch in order, and Enter switches', async () => {
    const user = userEvent.setup();
    openApp();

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
    openApp({ path: '/no/such/page' });

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Page not found');
    await waitFor(() => {
      expect(document.title).toBe('Page not found · Loopline');
    });

    await userEvent.click(screen.getByRole('link', { name: 'Back to the home page' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome to Loopline');
  });
});

describe('server status', () => {
  const status = () => screen.getByRole('status').textContent;

  it('shows loading, then running', async () => {
    openApp();

    expect(status()).toBe('Checking the server…');
    await waitFor(() => {
      expect(status()).toBe('The server is running.');
    });
  });

  it('tells a database problem apart from a server problem', async () => {
    fetchMock.mockImplementation(() => answer({ status: 'error', database: 'error' }, 503));
    openApp();

    await waitFor(() => {
      expect(status()).toBe('The server is running, but it cannot reach the database.');
    });
  });

  it.each([
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the empty 500 of the Vite proxy', () => Promise.resolve(new Response('', { status: 500 }))],
  ])('shows an error on %s, and recovers with the button', async (_name, failure) => {
    fetchMock.mockImplementationOnce(failure);
    openApp();
    await waitFor(() => {
      expect(status()).toBe('The server cannot be reached.');
    });

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));

    await waitFor(() => {
      expect(status()).toBe('The server is running.');
    });
  });
});
