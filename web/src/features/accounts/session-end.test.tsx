import type { ErrorResponse, UserResponse } from '@loopline/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { createMemoryRouter, type InitialEntry, type RouteObject } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { App } from '@/app.tsx';
import { createI18n } from '@/i18n/index.ts';
import { apiRequest } from '@/lib/api.ts';
import { routes } from '@/router.tsx';
import { createQueryClient } from './create-query-client.ts';
import { RequireUser } from './require-user.tsx';
import { CURRENT_USER_KEY } from './session.ts';
import { SignInPage } from './sign-in-page.tsx';
import { saveCurrentUser, useCurrentUser } from './use-current-user.ts';

const SARA: UserResponse['user'] = {
  id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea',
  name: 'Sara',
  email: 'sara@example.com',
  locale: 'en',
  profileCompleted: false,
  companyId: null,
};
const OMAR = { ...SARA, id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0deb', name: 'Omar' };
const COMPANY = '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dec';
const ENDED = 'Your session has ended. Sign in again.';
const GENERIC = 'Something went wrong. Try again.';

type Answer = () => Promise<Response>;

const failure =
  (status: number, code: ErrorResponse['error']['code']): Answer =>
  () =>
    Promise.resolve(Response.json({ error: { code, requestId: 'r' } }, { status }));
const success =
  (body: unknown): Answer =>
  () =>
    Promise.resolve(Response.json(body));
const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const noSession = failure(401, 'UNAUTHENTICATED');

/** An answer that arrives when the test says so. */
function later() {
  let arrive: (response: Response) => void = () => undefined;
  const promise = new Promise<Response>((resolve) => {
    arrive = resolve;
  });
  return {
    answer: () => promise,
    arrive: async (from: Answer) => {
      arrive(await from());
    },
  };
}

/** The answers of the server. `tasks`, `notes` and `save` do not exist yet: see the page below. */
const server = {
  me: vi.fn<Answer>(),
  signIn: vi.fn<Answer>(),
  tasks: vi.fn<Answer>(),
  notes: vi.fn<Answer>(),
  save: vi.fn<Answer>(),
};

function serverKnows(user: UserResponse['user']) {
  server.me.mockImplementation(success({ user }));
  server.tasks.mockImplementation(success(`tasks of ${user.name}`));
  server.notes.mockImplementation(success(`notes of ${user.name}`));
}

function serverKnowsNobody() {
  for (const mock of [server.me, server.tasks, server.notes, server.save]) {
    mock.mockImplementation(noSession);
  }
}

/** What the page below showed, at every render. */
let shown: string[];

beforeEach(() => {
  shown = [];
  for (const mock of Object.values(server)) mock.mockReset();
  serverKnows(SARA);
  server.save.mockImplementation(success('saved'));
  server.signIn.mockImplementation(() => {
    serverKnows(OMAR);
    return success({ status: 'signed_in', user: OMAR })();
  });
  vi.stubGlobal('fetch', (path: string) => {
    const name = path.replace('/api/auth/', '').replace('/api/', '');
    if (name === 'sign-in') return server.signIn();
    if (name === 'received-invitations') return success({ invitations: [] })();
    if (name in server) return server[name as keyof typeof server]();
    throw new Error(`unexpected request to ${path}`);
  });
});

// No real page loads data of a user yet. This one does, with the default settings.
function DataPage() {
  const { data: user } = useCurrentUser();
  const tasks = useQuery({
    queryKey: ['tasks'],
    queryFn: () => apiRequest(z.string(), '/api/tasks', { companyId: COMPANY }),
  });
  const notes = useQuery({
    queryKey: ['notes'],
    queryFn: () => apiRequest(z.string(), '/api/notes', { companyId: COMPANY }),
  });
  const save = useMutation({
    mutationFn: () =>
      apiRequest(z.string(), '/api/save', {
        method: 'POST',
        userId: user?.id ?? null,
        companyId: COMPANY,
      }),
  });
  const [openedBy] = useState(user?.name);
  const text = `${user?.name ?? 'nobody'}: ${tasks.data ?? '-'}, ${notes.data ?? '-'}, opened by ${openedBy ?? 'nobody'}`;
  shown.push(text);
  return (
    <>
      <h1>{text}</h1>
      <button
        type="button"
        onClick={() => {
          save.mutate();
        }}
      >
        Save
      </button>
    </>
  );
}

// At the address that opens after signing in, for somebody without a company.
const DATA_ROUTES: RouteObject[] = [
  { Component: RequireUser, children: [{ path: '/start', Component: DataPage }] },
  { path: '/sign-in', Component: SignInPage },
  { path: '/sign-up', element: <h1>Sign-up</h1> },
];
const pageOf = (name: string) => `${name}: tasks of ${name}, notes of ${name}, opened by ${name}`;

function openApp({
  use = DATA_ROUTES,
  path = use === DATA_ROUTES ? '/start' : '/',
  browser = 'en',
}: { use?: RouteObject[]; path?: InitialEntry; browser?: string } = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(use, { initialEntries: [path] });
  const visited: string[] = [];
  router.subscribe((next) => {
    if (next.navigation.state === 'idle') visited.push(next.location.pathname);
  });
  const queryClient = createQueryClient();
  render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  /** What React Query does when the user comes back to the tab. */
  const askAgain = (queryKey: string[]) => act(() => queryClient.refetchQueries({ queryKey }));
  return { user: userEvent.setup(), router, visited, queryClient, askAgain };
}

async function openDataPage() {
  const app = openApp();
  await screen.findByText(pageOf('Sara'));
  return app;
}

async function signInAsOmar(user: ReturnType<typeof openApp>['user']) {
  await user.type(await screen.findByLabelText('Email'), 'omar@example.com');
  await user.type(screen.getByLabelText('Password'), 'camel under the moon{Enter}');
}

describe('a visitor', () => {
  it.each([
    ['en', 'Sign in'],
    ['ar', 'تسجيل الدخول'],
  ])('goes from the home page to sign-in, without a message (%s)', async (browser, title) => {
    server.me.mockImplementation(noSession);
    const { router, visited } = openApp({ use: routes, browser });
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(title);
    // Replaced in the history, so Back does not lead to a page that sends them here again.
    expect(router.state.historyAction).toBe('REPLACE');
    expect(visited).toEqual(['/sign-in']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('never sees the message, also when many requests say that nobody is signed in', async () => {
    serverKnowsNobody();
    const { router, queryClient, askAgain } = openApp();
    await screen.findByLabelText('Email');
    await act(() =>
      queryClient
        .query({
          queryKey: ['x'],
          queryFn: () => apiRequest(z.string(), '/api/tasks', { companyId: COMPANY }),
        })
        .catch(() => undefined),
    );
    await askAgain(CURRENT_USER_KEY);
    expect(screen.queryByRole('alert')).toBeNull();

    // Also not when the page opens again: it looks for the message only then.
    await act(() => router.navigate('/sign-up'));
    await act(() => router.navigate('/sign-in'));
    await screen.findByLabelText('Email');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('still sees the not-found page', async () => {
    server.me.mockImplementation(noSession);
    openApp({ use: routes, path: '/no/such/page' });
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Page not found');
  });
});

describe('the end of a session', () => {
  it.each(['who am I', 'reading', 'writing'])('is noticed by any request: %s', async (kind) => {
    const { user, visited, askAgain } = await openDataPage();
    serverKnowsNobody();
    server.tasks.mockClear();
    if (kind === 'who am I') await askAgain(CURRENT_USER_KEY);
    if (kind === 'reading') await askAgain(['tasks']);
    if (kind === 'writing') await user.click(screen.getByRole('button', { name: 'Save' }));

    expect((await screen.findByRole('alert')).textContent).toBe(ENDED);
    expect(visited).toEqual(['/sign-in']);
    // At once, and not after three more tries.
    if (kind === 'reading') expect(server.tasks).toHaveBeenCalledTimes(1);
  });

  it('has the message in Arabic too, on the real pages', async () => {
    const { askAgain } = openApp({ use: routes, browser: 'ar' });
    await screen.findByRole('heading', { level: 1, name: 'كيف تريد أن تبدأ؟' });
    serverKnowsNobody();
    await askAgain(CURRENT_USER_KEY);
    expect((await screen.findByRole('alert')).textContent).toBe('انتهت جلستك. سجّل الدخول من جديد.');
  });

  it('several answers at the same moment: one redirect and one message', async () => {
    const { user, visited, queryClient } = await openDataPage();
    serverKnowsNobody();
    const save = later();
    server.save.mockImplementation(save.answer);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await act(async () => {
      await Promise.all([queryClient.refetchQueries(), save.arrive(noSession)]);
    });
    await screen.findByRole('alert');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(visited).toEqual(['/sign-in']);
  });

  it('a wrong password is a 401 too, but it ends nothing', async () => {
    const { user, visited } = await openDataPage();
    server.save.mockImplementation(failure(401, 'INVALID_CREDENTIALS'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await act(() => Promise.resolve());
    expect(server.save).toHaveBeenCalledTimes(1);
    expect(screen.getByText(pageOf('Sara'))).toBeTruthy();
    expect(visited).toEqual([]);
  });

  it('the message is gone after a refresh', async () => {
    const { router, askAgain } = await openDataPage();
    serverKnowsNobody();
    await askAgain(CURRENT_USER_KEY);
    await screen.findByRole('alert');

    // A refresh keeps only the address and the router's state.
    const { pathname } = router.state.location;
    const state: unknown = router.state.location.state;
    cleanup();
    openApp({ path: { pathname, state } });
    await screen.findByLabelText('Email');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('the message does not come back, and the next error takes its place', async () => {
    const { user, router, askAgain } = await openDataPage();
    serverKnowsNobody();
    await askAgain(CURRENT_USER_KEY);
    await screen.findByText(ENDED);
    server.signIn.mockImplementationOnce(failure(401, 'INVALID_CREDENTIALS'));
    await signInAsOmar(user);
    await screen.findByText('Email or password is incorrect');
    expect(screen.queryByText(ENDED)).toBeNull();

    await act(() => router.navigate('/sign-up'));
    await act(() => router.navigate('/sign-in'));
    await screen.findByLabelText('Email');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('another person on the same browser', () => {
  it('signs in after the first one, and never sees their data', async () => {
    const { user, queryClient, askAgain } = await openDataPage();
    serverKnowsNobody();
    await askAgain(CURRENT_USER_KEY);
    await screen.findByText(ENDED);
    expect(queryClient.getQueryData(['tasks'])).toBeUndefined();
    expect(queryClient.getMutationCache().getAll()).toEqual([]);

    shown = [];
    await signInAsOmar(user);
    await screen.findByText(pageOf('Omar'));
    expect(shown.filter((text) => text.includes('Sara'))).toEqual([]);
  });

  it('signs in in another tab: this tab changes to them, without a message', async () => {
    const { visited } = await openDataPage();
    // The cookie belongs to the whole browser, so the server now answers this tab as Omar.
    serverKnows(OMAR);
    // Coming back to this tab.
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await screen.findByText(pageOf('Omar'));
    // Also not what the page itself remembered, as `opened by`.
    const mixed = shown.filter((text) => text.includes('Sara') && text.includes('Omar'));
    expect(mixed).toEqual([]);
    // It is not the end of a session for this tab: no message and no sign-in page.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(visited).toEqual([]);
  });

  it('late answers to the first person change nothing', async () => {
    const { user, queryClient, askAgain } = await openDataPage();
    const [tasks, save] = [later(), later()];
    server.tasks.mockImplementation(tasks.answer);
    server.save.mockImplementation(save.answer);
    void queryClient.refetchQueries({ queryKey: ['tasks'] });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    server.me.mockImplementation(noSession);
    await askAgain(CURRENT_USER_KEY);
    await signInAsOmar(user);
    await screen.findByText(pageOf('Omar'));

    shown = [];
    await act(async () => {
      await tasks.arrive(success('tasks of Sara'));
      await save.arrive(noSession);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByText(pageOf('Omar'))).toBeTruthy();
    expect(shown.filter((text) => text.includes('Sara'))).toEqual([]);
  });

  it('a late "who am I?" from before the sign-in does not touch the new data', async () => {
    const me = later();
    serverKnows(OMAR);
    server.me.mockImplementationOnce(me.answer);
    const { queryClient } = openApp({ path: '/sign-in' });
    await act(() => saveCurrentUser(queryClient, OMAR));
    await screen.findByText(pageOf('Omar'));

    await act(async () => {
      await me.arrive(success({ user: SARA }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(OMAR);
    expect(queryClient.getQueryData(['tasks'])).toBe('tasks of Omar');
  });
});

describe('no connection', () => {
  it.each([
    ['en', 'Loading…', GENERIC, 'Try again', 'How do you want to start?'],
    ['ar', 'جارٍ التحميل…', 'حدث خطأ. حاول مرة أخرى.', 'إعادة المحاولة', 'كيف تريد أن تبدأ؟'],
  ])(
    'at the start: an error and "Try again", and no redirect (%s)',
    async (browser, loading, error, tryAgain, title) => {
      server.me.mockImplementation(offline);
      const { user, visited } = openApp({ use: routes, browser });
      expect(screen.getByRole('status').textContent).toBe(loading);
      expect((await screen.findByRole('alert')).textContent).toBe(error);

      await user.click(screen.getByRole('button', { name: tryAgain }));
      expect((await screen.findByRole('alert')).textContent).toBe(error);
      expect(visited).toEqual([]);

      serverKnows(SARA);
      await user.click(screen.getByRole('button', { name: tryAgain }));
      expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy();
      expect(visited).toEqual(['/start']);
    },
  );

  it('later: signs nobody out', async () => {
    const { user, visited, askAgain } = await openDataPage();
    server.me.mockImplementation(offline);
    server.save.mockImplementation(offline);
    await askAgain(CURRENT_USER_KEY);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(server.save).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(pageOf('Sara'))).toBeTruthy();
    expect(visited).toEqual([]);
  });
});
