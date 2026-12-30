import type { ErrorResponse, UserResponse } from '@loopline/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';
import { createQueryClient } from './create-query-client.ts';
import { CURRENT_USER_KEY } from './session.ts';

const SARA = { email: 'sara@example.com', password: 'camel under the moon' };
const USER: UserResponse['user'] = {
  id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea',
  name: 'Sara',
  email: SARA.email,
  locale: 'en',
  profileCompleted: false,
  companyId: null,
};
const GENERIC = 'Something went wrong. Try again.';
const ENDED = 'This sign-in has ended. Sign in again.';

type Answer = () => Promise<Response>;
type ErrorBody = Omit<ErrorResponse['error'], 'requestId'>;

const failure =
  (status: number, error: ErrorBody): Answer =>
  () =>
    Promise.resolve(Response.json({ error: { ...error, requestId: 'r' } }, { status }));
const success =
  (body: unknown): Answer =>
  () =>
    Promise.resolve(Response.json(body));
const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const signedIn = success({ status: 'signed_in', user: USER });
const codeRequired = success({ status: 'code_required', resendInSeconds: 60 });

/** The answers of the server. A test replaces the ones it is about. */
const server = {
  me: vi.fn<Answer>(),
  signIn: vi.fn<Answer>(),
  openCode: vi.fn<Answer>(),
  verify: vi.fn<Answer>(),
  resend: vi.fn<Answer>(),
};
let sentBodies: unknown[];
let sentCodes: unknown[];

/** As the real server: whoever has just signed in is the answer to the next "who am I?". */
async function remember(answer: Promise<Response>): Promise<Response> {
  const response = await answer;
  const body = (await response.clone().json()) as object;
  if ('user' in body) server.me.mockImplementation(success({ user: body.user }));
  return response;
}

beforeEach(() => {
  sentBodies = [];
  sentCodes = [];
  for (const mock of Object.values(server)) mock.mockReset();
  server.me.mockImplementation(failure(401, { code: 'UNAUTHENTICATED' }));
  server.signIn.mockImplementation(signedIn);
  server.openCode.mockImplementation(
    success({ email: SARA.email, resendInSeconds: 0, emailFailed: false }),
  );
  server.verify.mockImplementation(success({ user: USER }));
  server.resend.mockImplementation(success({ resendInSeconds: 60 }));
  // Any address of sign-up is an error here: the two code pages must not mix them.
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    switch (`${init?.method ?? 'GET'} ${path}`) {
      case 'GET /api/auth/me':
        return server.me();
      case 'POST /api/auth/sign-in':
        sentBodies.push(JSON.parse(init?.body as string));
        return remember(server.signIn());
      case 'GET /api/auth/sign-in':
        return server.openCode();
      case 'POST /api/auth/sign-in/verify':
        sentCodes.push(JSON.parse(init?.body as string));
        return remember(server.verify());
      case 'POST /api/auth/sign-in/resend':
        return server.resend();
      case 'GET /health':
        return Promise.resolve(Response.json({ status: 'ok', database: 'ok' }));
      default:
        throw new Error(`unexpected request to ${path}`);
    }
  });
});

type PageOptions = { path?: string; browser?: string; state?: unknown };

function openPage({ path = '/sign-in', browser = 'en', state = null }: PageOptions = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(routes, { initialEntries: [{ pathname: path, state }] });
  const queryClient = createQueryClient();
  render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  return { user: userEvent.setup(), router, queryClient };
}

type Page = ReturnType<typeof openPage>;

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const submit = () => screen.getByRole('button', { name: 'Sign in' });
const pathIs = (router: Page['router'], path: string) =>
  waitFor(() => {
    expect(router.state.location.pathname).toBe(path);
  });

async function fillIn(user: Page['user']) {
  await user.type(field('Email'), SARA.email);
  await user.type(field('Password'), SARA.password);
}

/** The text under a field that has an error, or undefined. */
function errorUnder(label: string): string | null | undefined {
  const input = field(label);
  if (input.getAttribute('aria-invalid') !== 'true') return undefined;
  const id = (input.getAttribute('aria-describedby') ?? '').split(' ')[0] ?? '';
  return document.getElementById(id)?.textContent;
}

/** Everything that the keyboard reaches, in its order, until the focus leaves the page. */
async function tabOrder(user: Page['user']) {
  const order: (string | null)[] = [];
  for (;;) {
    await user.tab();
    const element = document.activeElement;
    if (element === null || element === document.body) return order;
    const label = element instanceof HTMLInputElement ? element.labels?.[0] : element;
    order.push(label?.textContent ?? null);
  }
}

describe('sign-in page', () => {
  it.each([
    ['en', 'ltr', 'Email', 'Password', 'Sign in'],
    ['ar', 'rtl', 'الإيميل', 'كلمة المرور', 'تسجيل الدخول'],
  ])(
    'a known device is signed in, without a code (%s)',
    async (browser, dir, email, password, title) => {
      const { user, router, queryClient } = openPage({ browser });
      expect(document.documentElement.dir).toBe(dir);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
      await waitFor(() => {
        expect(document.title).toBe(`${title} · Loopline`);
      });
      expect(screen.getByRole('button', { name: title })).toBeTruthy();

      const visited: string[] = [];
      router.subscribe((next) => visited.push(next.location.pathname));
      await user.type(field(email), ` ${SARA.email} `);
      await user.type(field(password), `${SARA.password}{Enter}`);
      await pathIs(router, '/');
      expect(sentBodies).toEqual([SARA]);
      expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(USER);
      expect(visited).toEqual(['/']);
    },
  );

  it.each([
    ['a new device', codeRequired],
    ['EMAIL_FAILED, because the password was correct', failure(503, { code: 'EMAIL_FAILED' })],
  ])('%s: opens the code page, and Back shows the email again', async (_name, answer) => {
    server.signIn.mockImplementation(answer);
    const { user, router } = openPage();
    await fillIn(user);
    await user.click(submit());
    await pathIs(router, '/sign-in/code');
    // Never the password: the browser keeps this state with its history.
    expect(router.state.location.state).toEqual({ email: SARA.email });

    await act(() => router.navigate(-1));
    await pathIs(router, '/sign-in');
    expect(field('Email').value).toBe(SARA.email);
    expect(field('Password').value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('while sending, says so, and a second click sends nothing', async () => {
    let answer: (response: Response) => void = () => undefined;
    server.signIn.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { user, router } = openPage();
    await fillIn(user);
    // Both before React draws the page again.
    act(() => {
      fireEvent.click(submit());
      fireEvent.click(submit());
    });
    await user.click(await screen.findByRole('button', { name: 'Signing in…' }));
    await user.type(field('Password'), '{Enter}');
    expect(sentBodies).toHaveLength(1);

    answer(await signedIn());
    await pathIs(router, '/');
  });

  it.each([
    ['a known device', signedIn, '/'],
    ['a new device', codeRequired, '/sign-in/code'],
  ])('forgets the password when the page closes: %s', async (_name, answer, next) => {
    server.signIn.mockImplementation(answer);
    const { user, router, queryClient } = openPage();
    await fillIn(user);
    await user.click(submit());
    await pathIs(router, next);
    await waitFor(() => {
      expect(queryClient.getMutationCache().getAll()).toEqual([]);
    });
  });
});

describe('sign-in errors', () => {
  it('shows field errors, focuses the first, and sends nothing', async () => {
    const { user } = openPage();
    await user.type(field('Email'), 'sara@example');
    await user.click(submit());
    await waitFor(() => {
      expect(errorUnder('Email')).toBe('Enter a valid email, like name@example.com');
    });
    expect(errorUnder('Password')).toBe('Enter your password.');
    expect(document.activeElement).toBe(field('Email'));

    // The rules for a new password do not count here: only empty and far too long.
    await user.type(field('Password'), 'x');
    expect(errorUnder('Password')).toBeUndefined();
    fireEvent.change(field('Password'), { target: { value: 'x'.repeat(129) } });
    await waitFor(() => {
      expect(errorUnder('Password')).toBe('Use 128 characters or fewer.');
    });
    expect(sentBodies).toEqual([]);
  });

  it('INVALID_CREDENTIALS: above the fields, both values stay, and it follows the language', async () => {
    server.signIn.mockImplementationOnce(failure(401, { code: 'INVALID_CREDENTIALS' }));
    const { user, router } = openPage();
    await fillIn(user);
    await user.click(submit());

    const box = await screen.findByRole('alert');
    expect(box.textContent).toBe('Email or password is incorrect');
    const isAbove = box.compareDocumentPosition(field('Email')) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(isAbove).toBeTruthy();
    expect(field('Email').value).toBe(SARA.email);
    expect(field('Password').value).toBe(SARA.password);
    // It must not say which of the two is wrong.
    expect(errorUnder('Email')).toBeUndefined();
    expect(errorUnder('Password')).toBeUndefined();

    await user.click(screen.getByRole('button', { name: 'العربية' }));
    expect(screen.getByRole('alert').textContent).toBe('الإيميل أو كلمة المرور غير صحيحة');

    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    await pathIs(router, '/');
  });

  it.each([
    [
      'TOO_MANY_ATTEMPTS',
      failure(429, { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 700 }),
      'Too many attempts. Try again in 12 minutes.',
    ],
    ['INTERNAL', failure(500, { code: 'INTERNAL' }), GENERIC],
    ['no connection', offline, GENERIC],
  ])('%s: keeps the form, and trying again works', async (_name, answer, text) => {
    server.signIn.mockImplementationOnce(answer);
    const { user, router } = openPage();
    await fillIn(user);
    await user.click(submit());
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(field('Password').value).toBe(SARA.password);

    await user.click(submit());
    await pathIs(router, '/');
  });
});

describe('who sees the sign-in pages', () => {
  it.each(['/sign-in', '/sign-in/code'])(
    '%s sends somebody who is signed in to their first page',
    async (path) => {
      server.me.mockImplementation(success({ user: USER }));
      const { router } = openPage({ path });
      await pathIs(router, '/');
    },
  );

  it('still works when the server cannot say who is signed in', async () => {
    server.me.mockImplementation(offline);
    const { user, router } = openPage();
    await fillIn(user);
    await user.click(submit());
    await pathIs(router, '/');
  });
});

describe('links between the pages', () => {
  it('to sign-up and back: the email moves along, the password does not', async () => {
    const { user, router } = openPage();
    await fillIn(user);
    await user.click(screen.getByRole('link', { name: 'Create an account' }));
    await pathIs(router, '/sign-up');
    expect(router.state.location.state).toEqual({ email: SARA.email });
    expect(field('Email').value).toBe(SARA.email);
    expect(field('Password').value).toBe('');

    await user.clear(field('Email'));
    await user.type(field('Email'), 'omar@example.com');
    await user.type(field('Password'), SARA.password);
    await user.click(screen.getByRole('link', { name: 'Sign in' }));
    await pathIs(router, '/sign-in');
    expect(router.state.location.state).toEqual({ email: 'omar@example.com' });
    expect(field('Email').value).toBe('omar@example.com');
    expect(field('Password').value).toBe('');
  });

  it('shows nothing that does not work yet, and follows the reading order', async () => {
    const { user } = openPage();
    expect(await tabOrder(user)).toEqual([
      'Skip to content',
      'Loopline',
      'العربية',
      'Email',
      'Password',
      'Show',
      'Sign in',
      'Create an account',
    ]);
  });
});

describe('code page for a new device', () => {
  const path = '/sign-in/code';
  const code = (label = 'Code') => screen.findByLabelText<HTMLInputElement>(label);

  it.each([
    [
      'en',
      'Confirm this new device',
      "We don't recognize this device. We sent a 6-digit code to sara@example.com. It works for 10 minutes.",
      'Code',
      '482915',
    ],
    [
      'ar',
      'تأكيد الجهاز الجديد',
      'لم نتعرّف على هذا الجهاز. أرسلنا رمزًا من 6 أرقام إلى sara@example.com. صلاحيته 10 دقائق.',
      'الرمز',
      '٤٨٢٩١٥',
    ],
  ])('a correct code signs the user in (%s)', async (browser, title, intro, label, typed) => {
    // No state, as in a new tab: everything comes from the server.
    const { user, router, queryClient } = openPage({ path, browser });
    await code(label);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
    expect(document.title).toBe(`${title} · Loopline`);
    expect(screen.getByText(SARA.email).closest('p')?.textContent).toBe(intro);

    await user.keyboard(`${typed}{Enter}`);
    await pathIs(router, '/');
    expect(sentCodes).toEqual([{ code: '482915' }]);
    expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(USER);
  });

  it('after a refresh asks the server again, and the countdown goes on', async () => {
    server.openCode.mockImplementation(
      success({ email: SARA.email, resendInSeconds: 42, emailFailed: false }),
    );
    openPage({ path });
    await code();
    cleanup();
    openPage({ path });
    await code();
    expect(server.openCode).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: /^Resend the code in 0:4[12]$/ })).toBeTruthy();
  });

  it.each([
    ['CODE_INVALID', 'That code is not correct. Check the digits and try again.', 'Confirm'],
    ['CODE_EXPIRED', 'This code no longer works. Request a new one.', 'Send a new code'],
  ] as const)('%s: under the field', async (errorCode, text, button) => {
    server.verify.mockImplementation(failure(400, { code: errorCode }));
    const { user } = openPage({ path });
    await code();
    await user.keyboard('482915{Enter}');
    await waitFor(() => {
      expect(errorUnder('Code')).toBe(text);
    });
    expect(screen.getByRole('button', { name: button })).toBeTruthy();
  });

  it('sends a new code', async () => {
    const { user } = openPage({ path });
    await code();
    await user.click(screen.getByRole('button', { name: 'Resend the code' }));
    expect(await screen.findByText('We sent a new code.')).toBeTruthy();
    expect(server.resend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['en', 'We need to confirm this device with a 6-digit code sent to sara@example.com.'],
    ['ar', 'نحتاج إلى تأكيد هذا الجهاز برمز من 6 أرقام نرسله إلى sara@example.com.'],
  ])('a failed email: does not say "We sent" (%s)', async (browser, intro) => {
    server.openCode.mockImplementation(
      success({ email: SARA.email, resendInSeconds: 0, emailFailed: true }),
    );
    const { user } = openPage({ path, browser });
    await screen.findByRole('alert');
    expect(screen.getByText(SARA.email).closest('p')?.textContent).toBe(intro);

    const tryAgain = browser === 'ar' ? 'إعادة المحاولة' : 'Try again';
    await user.click(screen.getByRole('button', { name: tryAgain }));
    expect(await code(browser === 'ar' ? 'الرمز' : 'Code')).toBeTruthy();
  });

  it('"Back to sign in" keeps the email, and says nothing about an end', async () => {
    const { user, router } = openPage({ path });
    await code();
    await user.click(screen.getByRole('link', { name: 'Back to sign in' }));
    await pathIs(router, '/sign-in');
    expect(field('Email').value).toBe(SARA.email);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['opening', 'confirming', 'resending'])(
    'no open attempt, found while %s: back to sign-in with a message',
    async (moment) => {
      const gone = failure(404, { code: 'NOT_FOUND' });
      if (moment === 'opening') server.openCode.mockImplementation(gone);
      server.verify.mockImplementation(gone);
      server.resend.mockImplementation(gone);
      const { user, router } = openPage({ path, state: { email: SARA.email } });
      if (moment !== 'opening') await code();
      if (moment === 'confirming') await user.keyboard('482915{Enter}');
      if (moment === 'resending') {
        await user.click(screen.getByRole('button', { name: 'Resend the code' }));
      }
      expect((await screen.findByRole('alert')).textContent).toBe(ENDED);
      expect(router.state.location.pathname).toBe('/sign-in');
      expect(field('Email').value).toBe(SARA.email);

      // The answer to the next try takes its place.
      server.signIn.mockImplementation(failure(401, { code: 'INVALID_CREDENTIALS' }));
      await user.type(field('Password'), 'wrong{Enter}');
      expect(await screen.findByText('Email or password is incorrect')).toBeTruthy();
      expect(screen.queryByText(ENDED)).toBeNull();
    },
  );
});
