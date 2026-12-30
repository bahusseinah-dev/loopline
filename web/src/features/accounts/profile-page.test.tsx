import {
  saveProfileRequestSchema,
  type ErrorResponse,
  type ProfileResponse,
  type Specialty,
} from '@loopline/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';
import { createQueryClient } from './create-query-client.ts';
import { CURRENT_USER_KEY } from './session.ts';

type Account = ProfileResponse;
type Answer = () => Promise<Response>;

const GENERIC = 'Something went wrong. Try again.';
const NOTHING = 'Choose at least one specialty, or "I don\'t code".';
const CHANGED =
  'Another person signed in on this browser, so the last changes were not saved. This is now the profile of Omar.';

const failure =
  (
    status: number,
    code: ErrorResponse['error']['code'],
    fields?: { path: string; rule: string }[],
  ) =>
  () =>
    Promise.resolve(Response.json({ error: { code, requestId: 'r', fields } }, { status }));
const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));

/** As the real server: one session for the whole browser, and the check of `requireUser`. */
let accounts: { sara: Account; omar: Account };
let signedIn: Account | undefined;
let puts: { openedFor: string | null; body: unknown }[];
/** Used once instead of the normal answer. */
let nextPut: Answer | undefined;
let nextMe: Answer | undefined;
let nextGet: Answer | undefined;

function account(id: string, name: string): Account {
  const email = `${name.toLowerCase()}@example.com`;
  const user = { id, name, email, locale: 'en' as const, profileCompleted: false, companyId: null };
  return { user, specialties: [] };
}

function savedBefore(who: Account, specialties: Specialty[]) {
  who.user.profileCompleted = true;
  who.specialties = specialties;
}

function answerPut(init: RequestInit): Promise<Response> {
  const openedFor = new Headers(init.headers).get('X-User-Id');
  const body: unknown = JSON.parse(init.body as string);
  puts.push({ openedFor, body });
  if (nextPut) {
    const answer = nextPut;
    nextPut = undefined;
    return answer();
  }
  if (!signedIn) return failure(401, 'UNAUTHENTICATED')();
  if (openedFor !== null && openedFor !== signedIn.user.id) return failure(409, 'USER_CHANGED')();
  const { name, specialties } = saveProfileRequestSchema.parse(body);
  signedIn.user = { ...signedIn.user, name, profileCompleted: true };
  signedIn.specialties = specialties;
  return Promise.resolve(Response.json(signedIn));
}

beforeEach(() => {
  accounts = {
    sara: account('01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea', 'Sara'),
    omar: account('01a2c3cb-f5a2-798a-93b0-b48ae2ee0deb', 'Omar'),
  };
  signedIn = accounts.sara;
  puts = [];
  nextPut = nextMe = nextGet = undefined;
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    const read = (once: Answer | undefined, body: () => unknown) => {
      if (once) return once();
      return signedIn ? Promise.resolve(Response.json(body())) : failure(401, 'UNAUTHENTICATED')();
    };
    let once: Answer | undefined;
    switch (`${init.method ?? 'GET'} ${path}`) {
      case 'GET /api/auth/me':
        [once, nextMe] = [nextMe, undefined];
        return read(once, () => ({ user: signedIn?.user }));
      case 'GET /api/profile':
        [once, nextGet] = [nextGet, undefined];
        return read(once, () => signedIn);
      case 'PUT /api/profile':
        return answerPut(init);
      case 'GET /health':
        return Promise.resolve(Response.json({ status: 'ok', database: 'ok' }));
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

function renderApp({ path = '/profile', browser = 'en' } = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = createQueryClient();
  const view = render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  return { user: userEvent.setup(), router, queryClient, view };
}

async function openForm(options?: Parameters<typeof renderApp>[0]) {
  const app = renderApp(options);
  await screen.findAllByRole('checkbox');
  return app;
}

const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const nameField = () => screen.getByLabelText<HTMLInputElement>('Name');
const submit = (name = 'Save') => screen.getByRole('button', { name });
const badge = () => screen.queryByTestId('full-stack-badge');

/** The ticked ones, with "~" before one that is partly selected. */
const ticked = () =>
  screen
    .getAllByRole<HTMLInputElement>('checkbox')
    .filter((one) => one.checked || one.indeterminate)
    .map((one) => {
      const title = document.getElementById(one.getAttribute('aria-labelledby') ?? '')?.textContent;
      return `${one.indeterminate ? '~' : ''}${title ?? ''}`;
    });

/** An answer that arrives when the test says so. */
function holdPut() {
  let release: () => void = () => undefined;
  nextPut = () =>
    new Promise((resolve) => {
      release = () => {
        const { openedFor, body } = puts.pop() ?? {};
        const headers = { 'X-User-Id': openedFor ?? '' };
        resolve(answerPut({ headers, body: JSON.stringify(body) }));
      };
    });
  return () =>
    act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
}

describe('the page', () => {
  it.each([
    {
      browser: 'en',
      title: 'Your profile',
      name: 'Name',
      group: 'Your specialties (one or more)',
      noCode: "I don't code",
      first: 'Continue',
      nothing: NOTHING,
    },
    {
      browser: 'ar',
      title: 'ملفك الشخصي',
      name: 'الاسم',
      group: 'تخصصاتك (واحد أو أكثر)',
      noCode: 'لا أبرمج',
      first: 'متابعة',
      nothing: 'اختر تخصصًا واحدًا على الأقل، أو «لا أبرمج».',
    },
  ])('a new user sees their name and nothing ticked ($browser)', async (text) => {
    const { user } = await openForm({ browser: text.browser });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(text.title);
    expect(screen.getByLabelText<HTMLInputElement>(text.name).value).toBe('Sara');
    const group = screen.getByRole('group', { name: text.group });
    const names = ['Full-stack', 'Frontend', 'Backend', 'Database', 'Mobile', text.noCode];
    expect(within(group).getAllByRole('checkbox')).toEqual(names.map(box));
    expect(ticked()).toEqual([]);

    await user.click(submit(text.first));
    expect(await screen.findByText(text.nothing)).toBeTruthy();
  });

  it('opens from the account menu', async () => {
    const { user, router } = renderApp({ path: '/' });
    await user.click(await screen.findByRole('button', { name: 'Account menu' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Profile' }));
    await screen.findAllByRole('checkbox');
    expect(router.state.location.pathname).toBe('/profile');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('sends a visitor to the sign-in page', async () => {
    signedIn = undefined;
    const { router } = renderApp();
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.pathname).toBe('/sign-in');
  });

  it('can try again when the profile does not load', async () => {
    nextGet = offline;
    const { user } = renderApp();
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findAllByRole('checkbox');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the choices', () => {
  it('Full-stack: partly selected, selects both, clears both, and the badge follows', async () => {
    const { user } = await openForm();
    expect(badge()).toBeNull();
    await user.click(box('Backend'));
    expect(ticked()).toEqual(['~Full-stack', 'Backend']);
    expect(badge()).toBeNull();

    await user.click(box('Full-stack'));
    expect(ticked()).toEqual(['Full-stack', 'Frontend', 'Backend']);
    expect(badge()?.textContent).toBe('Full-stack');

    await user.click(box('Database'));
    await user.click(box('Full-stack'));
    expect(ticked()).toEqual(['Database']);
    expect(badge()).toBeNull();

    await user.click(box('Full-stack'));
    await user.click(box('Frontend'));
    expect(ticked()).toEqual(['~Full-stack', 'Backend', 'Database']);
    expect(badge()).toBeNull();
    // One after the other is the same as Full-stack.
    await user.click(box('Frontend'));
    expect(ticked()).toEqual(['Full-stack', 'Frontend', 'Backend', 'Database']);
    expect(badge()).not.toBeNull();
    expect(puts).toEqual([]);
  });

  it.each(['Full-stack', 'Frontend', 'Backend', 'Database', 'Mobile'])(
    '"I don\'t code" and %s clear each other',
    async (name) => {
      const { user } = await openForm();
      await user.click(box(name));
      await user.click(box("I don't code"));
      expect(ticked()).toEqual(["I don't code"]);
      await user.click(box(name));
      expect(ticked()).not.toContain("I don't code");
      expect(box(name).checked).toBe(true);
    },
  );

  it('works with the keyboard, and a click on the hint counts', async () => {
    const { user } = await openForm();
    box('Full-stack').focus();
    await user.keyboard(' ');
    expect(ticked()).toEqual(['Full-stack', 'Frontend', 'Backend']);
    await user.click(screen.getByText('Storing the data'));
    expect(box('Database').checked).toBe(true);
  });
});

describe('saving', () => {
  it('nothing chosen: says so, sends nothing, and the message leaves with a choice', async () => {
    const { user } = await openForm();
    await user.click(submit('Continue'));
    const message = await screen.findByText(NOTHING);
    expect(document.activeElement).toBe(box('Full-stack'));
    expect(box('Full-stack').getAttribute('aria-describedby')).toContain(message.id);
    expect(box('Full-stack').getAttribute('aria-invalid')).toBe('true');
    await user.click(box('Mobile'));
    await waitFor(() => {
      expect(screen.queryByText(NOTHING)).toBeNull();
    });
    // Also after unticking the last one.
    await user.click(box('Mobile'));
    await user.click(submit('Continue'));
    await screen.findByText(NOTHING);
    expect(puts).toEqual([]);
  });

  it('shows a wrong name and a missing choice together, and starts at the name', async () => {
    const { user } = await openForm();
    await user.clear(nameField());
    await user.click(submit('Continue'));
    await screen.findByText('Enter your name.');
    expect(screen.getByText(NOTHING)).toBeTruthy();
    expect(document.activeElement).toBe(nameField());
    fireEvent.change(nameField(), { target: { value: 'x'.repeat(101) } });
    await screen.findByText('Use 100 characters or fewer.');
    expect(puts).toEqual([]);
  });

  it('first save: "Continue" opens the next page, and later it is "Save"', async () => {
    const { user, router } = await openForm();
    await user.click(box('Full-stack'));
    await user.click(box('Mobile'));
    await user.click(submit('Continue'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(puts).toEqual([
      {
        openedFor: accounts.sara.user.id,
        body: { name: 'Sara', specialties: ['frontend', 'backend', 'mobile'] },
      },
    ]);
    await act(() => router.navigate('/profile'));
    await screen.findByRole('button', { name: 'Save' });
    expect(ticked()).toEqual(['Full-stack', 'Frontend', 'Backend', 'Mobile']);
  });

  it('"I don\'t code" sends an empty list, and is ticked again after a reload', async () => {
    const { user, view, router } = await openForm();
    await user.click(box("I don't code"));
    await user.click(submit('Continue'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(puts[0]?.body).toEqual({ name: 'Sara', specialties: [] });
    view.unmount();
    await openForm();
    expect(ticked()).toEqual(["I don't code"]);
    expect(submit('Save')).toBeTruthy();
  });

  it('"Saved." leaves with any change, and the new name is in the menu at once', async () => {
    savedBefore(accounts.sara, ['mobile']);
    const { user, router } = await openForm();
    await user.clear(nameField());
    await user.type(nameField(), '  Zain ');
    // Next to the circle is the saved name, not the typed one.
    expect(screen.getByText('Sara')).toBeTruthy();
    await user.click(submit());
    await screen.findByText('Saved.');
    expect(router.state.location.pathname).toBe('/profile');
    expect(nameField().value).toBe('Zain');
    expect(screen.getByText('Zain')).toBeTruthy();
    const circle = screen.getByRole('button', { name: 'Account menu' });
    expect(circle.textContent).toBe('Z');

    await user.type(nameField(), 'a');
    expect(screen.queryByText('Saved.')).toBeNull();
    await user.click(submit());
    await screen.findByText('Saved.');
    await user.click(box('Database'));
    expect(screen.queryByText('Saved.')).toBeNull();

    await user.click(circle);
    expect(within(await screen.findByRole('menu')).getByText('Zaina')).toBeTruthy();
  });

  it('does not say "Saved." about something typed while it was sent', async () => {
    savedBefore(accounts.sara, ['mobile']);
    const { user } = await openForm();
    const release = holdPut();
    await user.click(submit());
    await screen.findByRole('button', { name: 'Saving…' });
    await user.type(nameField(), 'h');
    await release();
    expect(submit('Save')).toBeTruthy();
    expect(screen.queryByText('Saved.')).toBeNull();
    expect(nameField().value).toBe('Sarah');
    expect(accounts.sara.user.name).toBe('Sara');
  });

  it('a double click sends once', async () => {
    savedBefore(accounts.sara, ['mobile']);
    await openForm();
    const release = holdPut();
    // Both before React draws the page again.
    act(() => {
      fireEvent.click(submit());
      fireEvent.click(submit());
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Saving…' }));
    expect(puts).toHaveLength(1);
    await release();
    expect(screen.getByText('Saved.')).toBeTruthy();
    expect(puts).toHaveLength(1);
  });

  it.each([
    ['no connection', offline],
    ['INTERNAL', failure(500, 'INTERNAL')],
    [
      'a list that the server refuses',
      failure(400, 'VALIDATION', [{ path: 'specialties', rule: 'x' }]),
    ],
  ])('%s: keeps what was typed, and trying again works', async (_name, answer) => {
    const { user, router } = await openForm();
    await user.type(nameField(), 'h');
    await user.click(box('Database'));
    nextPut = answer;
    await user.click(submit('Continue'));
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    expect(nameField().value).toBe('Sarah');
    expect(ticked()).toEqual(['Database']);
    expect(router.state.location.pathname).toBe('/profile');

    await user.click(submit('Continue'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(accounts.sara).toMatchObject({ user: { name: 'Sarah' }, specialties: ['database'] });
  });

  it("puts the server's error about the name under the name", async () => {
    savedBefore(accounts.sara, ['mobile']);
    const { user } = await openForm();
    nextPut = failure(400, 'VALIDATION', [{ path: 'name', rule: 'too_big' }]);
    await user.click(submit());
    await screen.findByText('Use 100 characters or fewer.');
    expect(document.activeElement).toBe(nameField());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('UNAUTHENTICATED: opens the sign-in page with the usual message', async () => {
    savedBefore(accounts.sara, ['mobile']);
    const { user } = await openForm();
    signedIn = undefined;
    await user.click(submit());
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your session has ended. Sign in again.',
    );
  });
});

describe('another person signs in from another tab', () => {
  beforeEach(() => {
    savedBefore(accounts.sara, ['mobile']);
    savedBefore(accounts.omar, ['backend']);
  });

  /** Sara changes her form, and then Omar signs in somewhere else. This tab does not notice. */
  async function openSarasForm() {
    const app = await openForm();
    await app.user.clear(nameField());
    await app.user.type(nameField(), 'Sara typed this');
    await app.user.click(box('Database'));
    signedIn = accounts.omar;
    return app;
  }

  async function expectOmarsPage() {
    await waitFor(() => {
      expect(nameField().value).toBe('Omar');
    });
    expect(ticked()).toEqual(['~Full-stack', 'Backend']);
    expect(screen.getByRole('button', { name: 'Account menu' }).textContent).toBe('O');
    expect(document.body.textContent).not.toContain('Sara');
  }

  it("Sara's form is never saved on Omar's account", async () => {
    const before = structuredClone(accounts);
    const { user, router } = await openSarasForm();
    await user.click(submit());
    expect((await screen.findByRole('alert')).textContent).toBe(CHANGED);
    await expectOmarsPage();
    expect(puts.map((put) => put.openedFor)).toEqual([accounts.sara.user.id]);
    expect(accounts).toEqual(before);

    // Omar's own form works, and the message does not come back.
    await user.click(box('Frontend'));
    await user.click(submit());
    await screen.findByText('Saved.');
    expect(puts[1]?.openedFor).toBe(accounts.omar.user.id);
    expect(accounts.omar.specialties).toEqual(['backend', 'frontend']);
    expect(accounts.sara).toEqual(before.sara);
    expect(screen.queryByRole('alert')).toBeNull();
    await act(() => router.navigate('/'));
    await act(() => router.navigate('/profile'));
    await screen.findAllByRole('checkbox');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("the header stays Sara's even when the app already knows about Omar", async () => {
    const { queryClient } = await openSarasForm();
    // Both before React draws the page again: the app says Omar, the form is still Sara's.
    act(() => {
      queryClient.setQueryData(CURRENT_USER_KEY, accounts.omar.user);
      fireEvent.click(submit());
    });
    await expectOmarsPage();
    // Really sent, and with the person the form was opened for.
    expect(puts.map((put) => put.openedFor)).toEqual([accounts.sara.user.id]);
    expect(accounts.omar).toMatchObject({ user: { name: 'Omar' }, specialties: ['backend'] });
  });

  it('coming back to the tab shows the page of Omar, without a message', async () => {
    const { queryClient } = await openSarasForm();
    await act(() => queryClient.refetchQueries({ queryKey: CURRENT_USER_KEY }));
    await expectOmarsPage();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('the profile is the first answer that shows it: the whole page becomes his', async () => {
    const { router } = renderApp({ path: '/' });
    await screen.findByRole('button', { name: 'Account menu' });
    signedIn = accounts.omar;
    nextMe = offline;
    await act(() => router.navigate('/profile'));
    await screen.findAllByRole('checkbox');
    await expectOmarsPage();
  });

  it('no connection after USER_CHANGED: still nothing is saved, and trying again works', async () => {
    const { user } = await openSarasForm();
    nextMe = offline;
    await user.click(submit());
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    expect(nameField().value).toBe('Sara typed this');
    await user.click(submit());
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(CHANGED);
    });
    await expectOmarsPage();
    expect(accounts.omar.specialties).toEqual(['backend']);
  });

  it('a late answer to Sara does not bring her back', async () => {
    const { user, queryClient } = await openForm();
    const release = holdPut();
    await user.type(nameField(), 'h');
    await user.click(submit());
    await screen.findByRole('button', { name: 'Saving…' });
    const answer = structuredClone(accounts.sara);
    signedIn = accounts.omar;
    await act(() => queryClient.refetchQueries({ queryKey: CURRENT_USER_KEY }));
    await expectOmarsPage();
    // The server had saved it for Sara before Omar came.
    signedIn = answer;
    await release();
    signedIn = accounts.omar;
    await expectOmarsPage();
  });
});
