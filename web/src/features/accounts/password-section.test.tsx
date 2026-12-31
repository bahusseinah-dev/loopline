import type { ErrorResponse, UserResponse } from '@loopline/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';
import { createQueryClient } from './create-query-client.ts';

type User = UserResponse['user'];
type Answer = () => Promise<Response>;

const OLD = 'camel under the moon';
const NEW = 'a river behind the hill';
const DONE = 'Your password was changed. You are signed out on your other devices.';

const user = (id: string, name: string): User => ({
  id,
  name,
  email: `${name.toLowerCase()}@example.com`,
  locale: 'en',
  profileCompleted: true,
  companyId: null,
});
const SARA = user('01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea', 'Sara');
const OMAR = user('01a2c3cb-f5a2-798a-93b0-b48ae2ee0deb', 'Omar');

const failure =
  (status: number, code: ErrorResponse['error']['code'], more: object = {}): Answer =>
  () =>
    Promise.resolve(Response.json({ error: { code, requestId: 'r', ...more } }, { status }));
const refused = (rule: string) =>
  failure(400, 'VALIDATION', { fields: [{ path: 'password', rule }] });
const wrongPassword = failure(401, 'INVALID_CREDENTIALS');
const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));

let signedIn: User | undefined;
let posts: { openedFor: string | null; body: unknown }[];
let answer: Answer;

beforeEach(() => {
  signedIn = SARA;
  posts = [];
  answer = () => Promise.resolve(Response.json({ user: signedIn }));
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    const read = (body: object) =>
      signedIn ? Promise.resolve(Response.json(body)) : failure(401, 'UNAUTHENTICATED')();
    switch (`${init.method ?? 'GET'} ${path}`) {
      case 'GET /api/auth/me':
        return read({ user: signedIn });
      case 'GET /api/profile':
        return read({ user: signedIn, specialties: ['mobile'] });
      case 'POST /api/auth/password':
        posts.push({
          openedFor: new Headers(init.headers).get('X-User-Id'),
          body: JSON.parse(init.body as string) as unknown,
        });
        return answer();
      default:
        throw new Error(`unexpected request to ${path}`);
    }
  });
});

function renderApp(browser = 'en') {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(routes, { initialEntries: ['/profile'] });
  const queryClient = createQueryClient();
  render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  return { user: userEvent.setup(), router, queryClient };
}

const opener = () => screen.findByRole('button', { name: 'Change password' });
const current = () => screen.getByLabelText<HTMLInputElement>('Current password');
const next = () => screen.getByLabelText<HTMLInputElement>('New password');
const save = () => screen.getByRole('button', { name: 'Save new password' });
/** The text that a screen reader reads with the field. */
const noteOf = (field: HTMLElement) =>
  (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');

async function openForm(browser?: string) {
  const app = renderApp(browser);
  await app.user.click(await opener());
  return app;
}

async function filled(password = NEW) {
  const app = await openForm();
  await app.user.type(current(), OLD);
  await app.user.type(next(), password);
  return app;
}

/** An answer that arrives when the test says so. */
function hold(then: Answer) {
  let release: () => void = () => undefined;
  answer = () =>
    new Promise((resolve) => {
      release = () => {
        resolve(then());
      };
    });
  return () =>
    act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
}

describe('the section', () => {
  it.each([
    {
      browser: 'en',
      title: 'Password',
      open: 'Change password',
      intro: 'You will be signed out on your other devices.',
      current: 'Current password',
      next: 'New password',
      forgot: 'Forgot it? Sign out, then press "Forgot your password?" on the sign-in page.',
      save: 'Save new password',
      cancel: 'Cancel',
      wrong: 'Current password is incorrect.',
      same: 'Choose a password different from the current one.',
      done: DONE,
    },
    {
      browser: 'ar',
      title: 'كلمة المرور',
      open: 'تغيير كلمة المرور',
      intro: 'ستخرج من حسابك على أجهزتك الأخرى.',
      current: 'كلمة المرور الحالية',
      next: 'كلمة المرور الجديدة',
      forgot: 'نسيتها؟ سجّل الخروج، ثم اضغط «نسيت كلمة المرور؟» في صفحة الدخول.',
      save: 'حفظ كلمة المرور الجديدة',
      cancel: 'إلغاء',
      wrong: 'كلمة المرور الحالية غير صحيحة.',
      same: 'اختر كلمة مرور مختلفة عن الحالية.',
      done: 'تم تغيير كلمة المرور. خرجت من حسابك على أجهزتك الأخرى.',
    },
  ])('shows every text, and changes the password ($browser)', async (text) => {
    const { user } = renderApp(text.browser);
    const section = await screen.findByRole('region', { name: text.title });
    expect(within(section).queryByLabelText(text.current)).toBeNull();
    await user.click(within(section).getByRole('button', { name: text.open }));
    expect(within(section).getByText(text.intro)).toBeTruthy();
    expect(within(section).getByRole('button', { name: text.cancel })).toBeTruthy();
    const field = within(section).getByLabelText(text.current);
    expect(document.activeElement).toBe(field);
    expect(noteOf(field)).toBe(text.forgot);

    await user.type(field, OLD);
    await user.type(within(section).getByLabelText(text.next), NEW);
    const button = within(section).getByRole('button', { name: text.save });
    answer = wrongPassword;
    await user.click(button);
    await within(section).findByText(text.wrong);
    answer = refused('same_as_current');
    await user.click(button);
    await within(section).findByText(text.same);
    answer = () => Promise.resolve(Response.json({ user: signedIn }));
    await user.click(button);
    await within(section).findByText(text.done);
    expect(posts.at(-1)).toEqual({
      openedFor: SARA.id,
      body: { currentPassword: OLD, password: NEW },
    });
  });

  it('is not there while a new user completes their profile', async () => {
    signedIn = { ...SARA, profileCompleted: false };
    renderApp();
    await screen.findByRole('button', { name: 'Continue' });
    expect(screen.queryByRole('region', { name: 'Password' })).toBeNull();
  });

  it('tells a password manager which field is which, and for whom', async () => {
    await openForm();
    expect(current().autocomplete).toBe('current-password');
    expect(next().autocomplete).toBe('new-password');
    expect([current().type, next().type]).toEqual(['password', 'password']);
    const username = document.querySelector<HTMLInputElement>('[autocomplete="username"]');
    expect(username?.value).toBe(SARA.email);
    expect(username?.hidden).toBe(true);
  });
});

describe('the fields are empty again', () => {
  it('after Cancel, which sends nothing', async () => {
    const { user } = await filled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Current password')).toBeNull();
    // The keyboard goes on where it was.
    expect(document.activeElement).toBe(await opener());
    await user.click(await opener());
    expect([current().value, next().value]).toEqual(['', '']);
    expect(posts).toEqual([]);
  });

  it('after success, and nothing remembers the passwords', async () => {
    const { user, router, queryClient } = await filled();
    await user.click(save());
    await screen.findByText(DONE);
    expect(screen.queryByLabelText('Current password')).toBeNull();
    expect(document.activeElement).toBe(await opener());
    expect(router.state.location.pathname).toBe('/profile');

    await waitFor(() => {
      expect(queryClient.getMutationCache().getAll()).toEqual([]);
    });
    const { location } = router.state;
    const kept = JSON.stringify([
      location,
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ]);
    for (const password of [OLD, NEW]) expect(kept).not.toContain(password);

    await user.click(await opener());
    expect([current().value, next().value]).toEqual(['', '']);
    // The message was about the change before.
    expect(screen.queryByText(DONE)).toBeNull();
  });
});

describe('errors', () => {
  it('a wrong current password: under its field, on the same page, and the new one stays', async () => {
    const { user, router } = await filled();
    answer = wrongPassword;
    await user.click(save());
    await screen.findByText('Current password is incorrect.');
    expect(noteOf(current())).toContain('Current password is incorrect.');
    expect(document.activeElement).toBe(current());
    expect(next().value).toBe(NEW);
    expect(router.state.location.pathname).toBe('/profile');
    expect(screen.queryByRole('alert')).toBeNull();

    // The message leaves while they correct it.
    await user.type(current(), 'x');
    expect(screen.queryByText('Current password is incorrect.')).toBeNull();
  });

  it.each([
    ['too_common', 'This password is common and easy to guess. Choose another one.'],
    ['same_as_current', 'Choose a password different from the current one.'],
  ])('%s from the server: under the new password', async (rule, text) => {
    const { user } = await filled();
    answer = refused(rule);
    await user.click(save());
    await screen.findByText(text);
    expect(noteOf(next())).toBe(text);
    expect(document.activeElement).toBe(next());
    expect(current().value).toBe(OLD);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('empty or short fields: says so, and sends nothing', async () => {
    const { user } = await openForm();
    await user.type(next(), 'short');
    await user.click(save());
    await screen.findByText('Enter your password.');
    expect(noteOf(next())).toBe('Use at least 8 characters.');
    expect(document.activeElement).toBe(current());
    expect(posts).toEqual([]);
  });

  it.each([
    [2_400, 'Too many attempts. Try again in 40 minutes.'],
    [3_600, 'Too many attempts. Try again in an hour.'],
  ])('too many attempts: says when to try again (%i s)', async (retryAfterSeconds, text) => {
    const { user } = await filled();
    answer = failure(429, 'TOO_MANY_ATTEMPTS', { retryAfterSeconds });
    await user.click(save());
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect([current().value, next().value]).toEqual([OLD, NEW]);
  });

  it('no connection: keeps both, and trying again works', async () => {
    const { user } = await filled();
    const works = answer;
    answer = offline;
    await user.click(save());
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.');
    answer = works;
    await user.click(save());
    await screen.findByText(DONE);
  });

  it('UNAUTHENTICATED: opens the sign-in page with the usual message', async () => {
    const { user } = await filled();
    answer = failure(401, 'UNAUTHENTICATED');
    await user.click(save());
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your session has ended. Sign in again.',
    );
  });
});

describe('while it is sent', () => {
  it('a double click sends once, and Cancel waits for the answer', async () => {
    await filled();
    const release = hold(answer);
    act(() => {
      // Both before React draws the page again.
      fireEvent.click(save());
      fireEvent.click(save());
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Saving…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(current().value).toBe(OLD);
    await release();
    expect(screen.getByText(DONE)).toBeTruthy();
    expect(posts).toHaveLength(1);
  });

  it('somebody else signed in from another tab: their page opens, without the passwords', async () => {
    const { user } = await filled();
    signedIn = OMAR;
    answer = failure(409, 'USER_CHANGED');
    await user.click(save());
    expect((await screen.findByRole('alert')).textContent).toContain(
      'This is now the profile of Omar.',
    );
    expect(posts[0]?.openedFor).toBe(SARA.id);
    expect(screen.queryByLabelText('Current password')).toBeNull();
    expect(screen.queryByText(DONE)).toBeNull();
  });
});
