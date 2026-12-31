import type { UserResponse } from '@loopline/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';
import { createQueryClient } from './create-query-client.ts';
import { tellOtherTabs } from './other-tabs.ts';
import { CURRENT_USER_KEY } from './session.ts';

const SARA: UserResponse['user'] = {
  id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea',
  name: 'sara Alahmad',
  email: 'sara@example.com',
  locale: 'en',
  profileCompleted: false,
  companyId: null,
};
const OMAR = { ...SARA, id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0deb', name: 'Omar' };
const FAILED = 'We could not sign you out. You may still be signed in. Try again.';

type Answer = () => Promise<Response>;

const failure =
  (status: number, code: string): Answer =>
  () =>
    Promise.resolve(Response.json({ error: { code, requestId: 'r' } }, { status }));
const success =
  (body: unknown): Answer =>
  () =>
    Promise.resolve(Response.json(body));
const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const noSession = failure(401, 'UNAUTHENTICATED');

/** As the real server: after this answer, nobody is signed in. */
const signedOut: Answer = () => {
  server.me.mockImplementation(noSession);
  return success({})();
};

const server = { me: vi.fn<Answer>(), signOut: vi.fn<Answer>() };

beforeEach(() => {
  server.me.mockReset().mockImplementation(success({ user: SARA }));
  server.signOut.mockReset().mockImplementation(signedOut);
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    switch (`${init?.method ?? 'GET'} ${path}`) {
      case 'GET /api/auth/me':
        return server.me();
      case 'GET /api/received-invitations':
        return success({ invitations: [] })();
      case 'POST /api/auth/sign-out':
        return server.signOut();
      case 'POST /api/auth/sign-in':
        server.me.mockImplementation(success({ user: OMAR }));
        return success({ status: 'signed_in', user: OMAR })();
      default:
        throw new Error(`unexpected request to ${path}`);
    }
  });
  // jsdom has no layout, so it does not have this. Radix measures the menu with it.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

function openApp({ path = '/', browser = 'en' } = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(routes, { initialEntries: ['/sign-up', path] });
  const queryClient = createQueryClient();
  render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  return { user: userEvent.setup(), router, queryClient };
}

type Opened = ReturnType<typeof openApp>;

const circle = (name = 'Account menu') => screen.findByRole('button', { name });
const pathIs = (router: Opened['router'], path: string) =>
  waitFor(() => {
    expect(router.state.location.pathname).toBe(path);
  });

async function clickSignOut(user: Opened['user']) {
  await user.click(await circle());
  await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
}

async function expectEmptySignInPage(router: Opened['router']) {
  expect((await screen.findByLabelText<HTMLInputElement>('Email')).value).toBe('');
  expect(router.state.location.pathname).toBe('/sign-in');
  expect(screen.queryByRole('alert')).toBeNull();
}

describe('account menu', () => {
  it.each([
    ['en', 'ltr', 'sara Alahmad', 'S', 'Account menu', 'Profile', 'Sign out', 'Sign in'],
    [
      'ar',
      'rtl',
      'سارة الأحمد',
      'س',
      'قائمة الحساب',
      'الملف الشخصي',
      'تسجيل الخروج',
      'تسجيل الدخول',
    ],
  ])('shows who is signed in, and signs out (%s)', async (...row) => {
    const [browser, dir, name, letter, label, profile, signOut, signIn] = row;
    server.me.mockImplementation(success({ user: { ...SARA, name } }));
    const { user, router, queryClient } = openApp({ browser });
    expect((await circle(label)).textContent).toBe(letter);
    await user.click(await circle(label));

    const menu = await screen.findByRole('menu');
    expect(menu.getAttribute('dir')).toBe(dir);
    expect(within(menu).getByText(name)).toBeTruthy();
    expect(within(menu).getByText(SARA.email)).toBeTruthy();
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([profile, signOut]);

    queryClient.setQueryData(['tasks'], 'tasks of Sara');
    await user.click(within(menu).getByRole('menuitem', { name: signOut }));
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(signIn);
    expect(router.state.location).toMatchObject({ pathname: '/sign-in', state: null });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(queryClient.getQueryData(['tasks'])).toBeUndefined();
    expect(queryClient.getQueryData(CURRENT_USER_KEY)).toBeNull();
  });

  it('works with the keyboard alone', async () => {
    const { user, router } = openApp();
    const button = await circle();
    for (let n = 0; n < 4; n += 1) await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');
    const item = await screen.findByRole('menuitem', { name: 'Profile' });
    await waitFor(() => {
      expect(document.activeElement).toBe(item);
    });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(button);
    });
    expect(server.signOut).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    const profile = await screen.findByRole('menuitem', { name: 'Profile' });
    await waitFor(() => {
      expect(document.activeElement).toBe(profile);
    });
    await user.keyboard('{ArrowDown}{Enter}');
    await expectEmptySignInPage(router);
  });

  it('is not there for a visitor on the not-found page, but signs out from there', async () => {
    const { user, router } = openApp({ path: '/no/such/page' });
    await clickSignOut(user);
    await expectEmptySignInPage(router);
    await act(() => router.navigate('/no/such/page'));
    await screen.findByRole('heading', { level: 1, name: 'Page not found' });
    expect(screen.queryByRole('button', { name: 'Account menu' })).toBeNull();
  });
});

describe('signing out', () => {
  it('says so while it runs, and a second click sends nothing', async () => {
    let arrive: (response: Response) => void = () => undefined;
    server.signOut.mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve;
      }),
    );
    const { user, router } = openApp();
    await user.click(await circle());
    const item = await screen.findByRole('menuitem', { name: 'Sign out' });
    // Both before React draws the page again.
    act(() => {
      fireEvent.click(item);
      fireEvent.click(item);
    });
    await user.click(await screen.findByRole('menuitem', { name: 'Signing out…' }));
    expect(server.signOut).toHaveBeenCalledTimes(1);
    // Nothing is claimed before the server has answered.
    expect(router.state.location.pathname).toBe('/start');

    arrive(await signedOut());
    await expectEmptySignInPage(router);
  });

  it.each([
    ['no connection', offline],
    ['INTERNAL', failure(500, 'INTERNAL')],
    ['an answer that is not ours', success({ hello: 'from a hotel wifi' })],
  ])('%s: stays signed in with a message, and trying again works', async (_name, answer) => {
    server.signOut.mockImplementationOnce(answer);
    const { user, router, queryClient } = openApp();
    await clickSignOut(user);
    expect((await screen.findByRole('alert')).textContent).toBe(FAILED);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(router.state.location.pathname).toBe('/start');
    expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(SARA);

    await user.click(screen.getByRole('button', { name: 'العربية' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'تعذّر تسجيل الخروج. قد تكون ما زلت داخل الموقع. حاول مرة أخرى.',
    );
    await user.click(screen.getByRole('button', { name: 'English' }));
    await clickSignOut(user);
    await expectEmptySignInPage(router);
  });

  it('another request finds no session meanwhile: still no message', async () => {
    let arrive: (response: Response) => void = () => undefined;
    server.signOut.mockReturnValue(
      new Promise((resolve) => {
        arrive = resolve;
      }),
    );
    const { user, router, queryClient } = openApp();
    await clickSignOut(user);
    server.me.mockImplementation(noSession);
    await act(() => queryClient.refetchQueries({ queryKey: CURRENT_USER_KEY }));
    await expectEmptySignInPage(router);
    await act(async () => {
      arrive(await signedOut());
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await expectEmptySignInPage(router);
  });

  it('Back does not return to the page, and the next person sees nothing old', async () => {
    const { user, router, queryClient } = openApp();
    await clickSignOut(user);
    await expectEmptySignInPage(router);
    await act(() => router.navigate(-1));
    await pathIs(router, '/sign-up');
    await act(() => router.navigate('/'));
    await expectEmptySignInPage(router);

    await user.type(screen.getByLabelText('Email'), 'omar@example.com');
    await user.type(screen.getByLabelText('Password'), 'camel under the moon{Enter}');
    expect((await circle()).textContent).toBe('O');
    expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(OMAR);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('the other tabs of the browser', () => {
  /** Another tab is another App: nothing is shared but the browser. */
  function listen() {
    const heard: unknown[] = [];
    const channel = new BroadcastChannel('loopline-sign-out');
    channel.onmessage = (event) => heard.push(event.data);
    return { heard, channel };
  }

  it('are told who signed out, and only after the server has answered', async () => {
    const { heard, channel } = listen();
    try {
      server.signOut.mockImplementationOnce(offline);
      const { user, router } = openApp();
      await clickSignOut(user);
      await screen.findByRole('alert');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(heard).toEqual([]);

      await clickSignOut(user);
      await expectEmptySignInPage(router);
      await waitFor(() => {
        expect(heard).toEqual([SARA.id]);
      });
    } finally {
      channel.close();
    }
  });

  it('leave at once and forget everything, without a message', async () => {
    const { router, queryClient } = openApp();
    await circle();
    queryClient.setQueryData(['tasks'], 'tasks of Sara');
    server.me.mockImplementation(noSession);
    tellOtherTabs(SARA.id);
    await expectEmptySignInPage(router);
    expect(queryClient.getQueryData(['tasks'])).toBeUndefined();
    expect(server.signOut).not.toHaveBeenCalled();
  });

  it('ignore it when they already belong to somebody else', async () => {
    server.me.mockImplementation(success({ user: OMAR }));
    const { router } = openApp();
    await circle();
    tellOtherTabs(SARA.id);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(router.state.location.pathname).toBe('/start');
    expect((await circle()).textContent).toBe('O');
  });
});
