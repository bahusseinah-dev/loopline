import type { ErrorResponse, OpenCodeResponse, UserResponse } from '@loopline/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, type InitialEntry } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createTestServer, openTab } from '@/features/companies/company-test-app.tsx';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';
import { createQueryClient } from './create-query-client.ts';
import { companyPath } from './first-page.ts';
import { CURRENT_USER_KEY } from './session.ts';

const EMAIL = 'sara@example.com';
const PASSWORD = 'camel under the moon';
const USER: UserResponse['user'] = {
  id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea',
  name: 'Sara',
  email: EMAIL,
  locale: 'en',
  profileCompleted: false,
  companyId: null,
};
const GENERIC = 'Something went wrong. Try again.';
const ENDED = 'This password reset has ended. Start again.';
const FORM = '/password-reset';
const CODE = '/password-reset/code';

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
const never: Answer = () => new Promise(() => undefined);
const open = (state: Partial<OpenCodeResponse> = {}) =>
  success({ email: EMAIL, resendInSeconds: 0, emailFailed: false, ...state });

/** The answers of the server. A test replaces the ones it is about. */
const server = {
  me: vi.fn<Answer>(),
  start: vi.fn<Answer>(),
  openCode: vi.fn<Answer>(),
  verify: vi.fn<Answer>(),
  resend: vi.fn<Answer>(),
};
let sentForms: unknown[];
let sentCodes: unknown[];

/** As the real server: whoever has just signed in is the answer to the next "who am I?". */
async function remember(answer: Promise<Response>): Promise<Response> {
  const response = await answer;
  const body = (await response.clone().json()) as object;
  if ('user' in body) server.me.mockImplementation(success({ user: body.user }));
  return response;
}

beforeEach(() => {
  sentForms = [];
  sentCodes = [];
  for (const mock of Object.values(server)) mock.mockReset();
  server.me.mockImplementation(failure(401, { code: 'UNAUTHENTICATED' }));
  server.start.mockImplementation(success({ resendInSeconds: 60 }));
  server.openCode.mockImplementation(open());
  server.verify.mockImplementation(success({ user: USER }));
  server.resend.mockImplementation(success({ resendInSeconds: 60 }));
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    switch (`${init?.method ?? 'GET'} ${path}`) {
      case 'GET /api/auth/me':
        return server.me();
      case 'POST /api/auth/password-reset':
        sentForms.push(JSON.parse(init?.body as string));
        return server.start();
      case 'GET /api/auth/password-reset':
        return server.openCode();
      case 'POST /api/auth/password-reset/verify':
        sentCodes.push(JSON.parse(init?.body as string));
        return remember(server.verify());
      case 'POST /api/auth/password-reset/resend':
        return server.resend();
      default:
        throw new Error(`unexpected request to ${path}`);
    }
  });
});

function openPage(entry: InitialEntry, browser = 'en') {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
  const queryClient = createQueryClient();
  render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  return { user: userEvent.setup(), router, queryClient };
}
type Page = ReturnType<typeof openPage>;

const field = (label: string) => screen.findByLabelText<HTMLInputElement>(label);
const button = (name: string) => screen.findByRole('button', { name });
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
const pathIs = (router: Page['router'], path: string) =>
  waitFor(() => {
    expect(router.state.location.pathname).toBe(path);
  });

/** The text under a field that has an error, or undefined. */
async function errorUnder(label: string): Promise<string | null | undefined> {
  const input = await field(label);
  if (input.getAttribute('aria-invalid') !== 'true') return undefined;
  const id = (input.getAttribute('aria-describedby') ?? '').split(' ')[0] ?? '';
  return document.getElementById(id)?.textContent;
}
const errorIs = (label: string, text: string | undefined) =>
  waitFor(async () => {
    expect(await errorUnder(label)).toBe(text);
  });

async function openCodePage(browser = 'en') {
  const page = openPage({ pathname: CODE, state: { email: EMAIL } }, browser);
  await field(browser === 'ar' ? 'الرمز' : 'Code');
  return page;
}

async function fillIn(user: Page['user'], code = '482915', password = PASSWORD) {
  await user.type(await field('Code'), code);
  await user.type(await field('New password'), password);
}

describe('the link on the sign-in page', () => {
  it.each([
    ['en', 'Email', 'Forgot your password?', 'Back to sign in'],
    ['ar', 'الإيميل', 'نسيت كلمة المرور؟', 'العودة إلى تسجيل الدخول'],
  ])(
    'carries the email and the page to return to, and back (%s)',
    async (lang, label, link, back) => {
      const returnTo = { path: '/companies/c1/profile' };
      const { user, router } = openPage({ pathname: '/sign-in', state: { returnTo } }, lang);
      await user.type(await field(label), EMAIL);
      await user.type(await field(lang === 'ar' ? 'كلمة المرور' : 'Password'), PASSWORD);
      // Password → Show → the link, and Enter opens it.
      await user.tab();
      await user.tab();
      expect(document.activeElement).toBe(screen.getByRole('link', { name: link }));
      await user.keyboard('{Enter}');

      await pathIs(router, FORM);
      expect(router.state.location.state).toEqual({ email: EMAIL, returnTo });
      expect((await field(label)).value).toBe(EMAIL);

      await user.click(screen.getByRole('link', { name: back }));
      await pathIs(router, '/sign-in');
      expect(router.state.location.state).toEqual({ email: EMAIL, returnTo });
      expect((await field(label)).value).toBe(EMAIL);
    },
  );
});

describe('asking for the code', () => {
  it.each([
    [
      'en',
      'ltr',
      'Reset your password',
      'Enter your email and we will send you a 6-digit code.',
      'Email',
      'Send the code',
    ],
    [
      'ar',
      'rtl',
      'إعادة تعيين كلمة المرور',
      'اكتب إيميلك، وسنرسل إليك رمزًا من 6 أرقام.',
      'الإيميل',
      'إرسال الرمز',
    ],
  ])('sends the email and the language of the page (%s)', async (...args) => {
    const [browser, dir, title, intro, label, submit] = args;
    const { user, router, queryClient } = openPage(FORM, browser);
    expect(document.documentElement.dir).toBe(dir);
    expect(heading()).toBe(title);
    await waitFor(() => {
      expect(document.title).toBe(`${title} · Loopline`);
    });
    expect(screen.getByText(intro)).toBeTruthy();
    const input = await field(label);
    expect(input.dir).toBe('ltr');

    await user.type(input, ` ${EMAIL} `);
    await user.click(await button(submit));
    await pathIs(router, CODE);
    expect(sentForms).toEqual([{ email: EMAIL, locale: browser }]);
    // Forgotten as soon as the page closes.
    await waitFor(() => {
      expect(queryClient.getMutationCache().getAll()).toEqual([]);
    });
  });

  it.each([
    ['sent', success({ resendInSeconds: 60 })],
    ['EMAIL_FAILED', failure(503, { code: 'EMAIL_FAILED' })],
  ])('%s: opens the code page, and Back shows the email again', async (_name, answer) => {
    server.start.mockImplementation(answer);
    const { user, router } = openPage(FORM);
    await user.type(await field('Email'), `${EMAIL}{Enter}`);
    await pathIs(router, CODE);
    expect(router.state.location.state).toEqual({ email: EMAIL });

    await act(() => router.navigate(-1));
    await pathIs(router, FORM);
    expect((await field('Email')).value).toBe(EMAIL);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a bad email: under the field, and nothing is sent', async () => {
    const { user } = openPage(FORM);
    await user.type(await field('Email'), 'sara@example{Enter}');
    await errorIs('Email', 'Enter a valid email, like name@example.com');
    expect(sentForms).toEqual([]);
  });

  it.each([
    [
      'TOO_MANY_ATTEMPTS',
      failure(429, { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 700 }),
      'Too many attempts. Try again in 12 minutes.',
    ],
    ['INTERNAL', failure(500, { code: 'INTERNAL' }), GENERIC],
    ['no connection', offline, GENERIC],
  ])('%s: keeps the email, and trying again works', async (_name, answer, text) => {
    server.start.mockImplementationOnce(answer);
    const { user, router } = openPage(FORM);
    await user.type(await field('Email'), `${EMAIL}{Enter}`);
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect((await field('Email')).value).toBe(EMAIL);
    await user.click(await button('Send the code'));
    await pathIs(router, CODE);
  });

  it('while sending, says so, and a second click sends nothing', async () => {
    server.start.mockImplementation(never);
    const { user } = openPage(FORM);
    await user.type(await field('Email'), EMAIL);
    const submit = await button('Send the code');
    act(() => {
      fireEvent.click(submit);
      fireEvent.click(submit);
    });
    await user.click(await button('Sending…'));
    expect(sentForms).toHaveLength(1);
  });
});

describe('the code and the new password', () => {
  it.each([
    [
      'en',
      'Set a new password',
      `We sent an email to ${EMAIL}. If it has a Loopline account, you will find a 6-digit code that works for 10 minutes.`,
      'Code',
      'New password',
      'Save and sign in',
      '482915',
    ],
    [
      'ar',
      'تعيين كلمة مرور جديدة',
      `أرسلنا إيميلًا إلى ${EMAIL}. إذا كان له حساب في Loopline، فستجد فيه رمزًا من 6 أرقام صلاحيته 10 دقائق.`,
      'الرمز',
      'كلمة المرور الجديدة',
      'حفظ وتسجيل الدخول',
      '٤٨٢ ٩١٥',
    ],
  ])('sent together, and the user is signed in (%s)', async (...args) => {
    const [browser, title, intro, codeLabel, passwordLabel, save, typed] = args;
    const { user, router, queryClient } = await openCodePage(browser);
    expect(heading()).toBe(title);
    expect(document.title).toBe(`${title} · Loopline`);
    const email = screen.getByText(EMAIL);
    expect(email.closest('p')?.textContent).toBe(intro);
    expect(email.dir).toBe('ltr');
    const code = await field(codeLabel);
    const password = await field(passwordLabel);
    expect([code.dir, code.autocomplete, password.autocomplete, password.type]).toEqual([
      'ltr',
      'one-time-code',
      'new-password',
      'password',
    ]);
    expect(document.activeElement).toBe(code);

    await user.keyboard(typed);
    await user.type(password, PASSWORD);
    await user.click(await button(save));
    await pathIs(router, '/start');
    expect(sentCodes).toEqual([{ code: '482915', password: PASSWORD }]);
    expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(USER);
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('the password is not in the address, the history, the storage or the memory after', async () => {
    const states: string[] = [];
    const { user, router, queryClient } = await openCodePage();
    router.subscribe(({ location }) => states.push(JSON.stringify(location)));
    await fillIn(user);
    await user.click(await button('Save and sign in'));
    await pathIs(router, '/start');
    expect(states.join()).not.toContain('camel');
    expect(JSON.stringify([localStorage, sessionStorage].map(Object.entries))).not.toContain(
      'camel',
    );
    await waitFor(() => {
      expect(queryClient.getMutationCache().getAll()).toEqual([]);
    });
  });

  it('works from the keyboard in the order it is read', async () => {
    const { user } = await openCodePage();
    const order: (string | null | undefined)[] = [];
    for (let n = 0; n < 5; n += 1) {
      await user.tab();
      const element = document.activeElement;
      const label = element instanceof HTMLInputElement ? element.labels?.[0] : element;
      order.push(label?.textContent);
    }
    expect(order).toEqual([
      'New password',
      'Show',
      'Save and sign in',
      'Resend the code',
      'Go back and change it',
    ]);
  });

  it('while saving, says so, and a second click sends nothing', async () => {
    server.verify.mockImplementation(never);
    const { user } = await openCodePage();
    await fillIn(user);
    const save = await button('Save and sign in');
    act(() => {
      fireEvent.click(save);
      fireEvent.click(save);
    });
    await user.click(await button('Saving…'));
    await user.type(await field('New password'), '{Enter}');
    expect(sentCodes).toHaveLength(1);
  });

  it('after a refresh asks the server again', async () => {
    await openCodePage();
    cleanup();
    await openCodePage();
    expect(server.openCode).toHaveBeenCalledTimes(2);
  });
});

describe('errors on the code page', () => {
  it('both fields empty: both errors, and nothing is sent', async () => {
    const { user } = await openCodePage();
    await user.click(await button('Save and sign in'));
    await errorIs('Code', 'Enter all 6 digits.');
    await errorIs('New password', 'Use at least 8 characters.');
    expect(document.activeElement).toBe(await field('Code'));
    expect(sentCodes).toEqual([]);

    // Typing in one field removes only its own error.
    await user.type(await field('New password'), 'c');
    await errorIs('New password', undefined);
    await errorIs('Code', 'Enter all 6 digits.');
  });

  it('a common password: under its field, the code stays, and it follows the language', async () => {
    server.verify.mockImplementationOnce(
      failure(400, { code: 'VALIDATION', fields: [{ path: 'password', rule: 'too_common' }] }),
    );
    const { user, router } = await openCodePage();
    await fillIn(user, '482915', 'password');
    await user.click(await button('Save and sign in'));
    await errorIs('New password', 'This password is common and easy to guess. Choose another one.');
    await errorIs('Code', undefined);
    expect((await field('Code')).value).toBe('482915');
    expect(document.activeElement).toBe(await field('New password'));
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(await button('العربية'));
    await errorIs('كلمة المرور الجديدة', 'كلمة المرور هذه شائعة وسهلة التخمين. اختر غيرها.');
    await user.click(await button('English'));

    await user.clear(await field('New password'));
    await user.type(await field('New password'), `${PASSWORD}{Enter}`);
    await pathIs(router, '/start');
    expect(sentCodes.at(-1)).toEqual({ code: '482915', password: PASSWORD });
  });

  it('a wrong code: under its field, and the password stays', async () => {
    server.verify.mockImplementationOnce(failure(400, { code: 'CODE_INVALID' }));
    const { user, router } = await openCodePage();
    await fillIn(user);
    await user.click(await button('Save and sign in'));
    await errorIs('Code', 'That code is not correct. Check the digits and try again.');
    await errorIs('New password', undefined);
    expect((await field('New password')).value).toBe(PASSWORD);
    expect(document.activeElement).toBe(await field('Code'));

    await user.clear(await field('Code'));
    await user.type(await field('Code'), '111111{Enter}');
    await pathIs(router, '/start');
    expect(sentCodes.at(-1)).toEqual({ code: '111111', password: PASSWORD });
  });

  it('an expired code: offers a new one, and the password stays', async () => {
    server.verify.mockImplementationOnce(failure(400, { code: 'CODE_EXPIRED' }));
    const { user, router } = await openCodePage();
    await fillIn(user);
    await user.click(await button('Save and sign in'));
    await errorIs('Code', 'This code no longer works. Request a new one.');
    expect(screen.queryByRole('button', { name: 'Save and sign in' })).toBeNull();
    // Enter must not send the dead code again.
    await user.type(await field('New password'), '{Enter}');
    expect(sentCodes).toHaveLength(1);

    await user.click(await button('Send a new code'));
    await screen.findByText('We sent a new code.');
    expect((await field('Code')).value).toBe('');
    expect((await field('New password')).value).toBe(PASSWORD);
    await user.type(await field('Code'), '111111{Enter}');
    await pathIs(router, '/start');
    expect(sentCodes.at(-1)).toEqual({ code: '111111', password: PASSWORD });
  });

  it.each([
    [
      'TOO_MANY_ATTEMPTS',
      failure(429, { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 700 }),
      'Too many attempts. Try again in 12 minutes.',
    ],
    ['no connection', offline, GENERIC],
  ])('%s: in the red box, and both fields stay', async (_name, answer, text) => {
    server.verify.mockImplementationOnce(answer);
    const { user } = await openCodePage();
    await fillIn(user);
    await user.click(await button('Save and sign in'));
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect((await field('Code')).value).toBe('482915');
    expect((await field('New password')).value).toBe(PASSWORD);
  });

  it('a failed email: no fields, and trying again keeps what was typed', async () => {
    const { user } = await openCodePage();
    await fillIn(user);
    server.resend.mockImplementationOnce(failure(503, { code: 'EMAIL_FAILED' }));
    await user.click(await button('Resend the code'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We could not send the email. Try again in a moment.',
    );
    expect(screen.queryByLabelText('New password')).toBeNull();
    await user.click(await button('Try again'));
    expect((await field('New password')).value).toBe(PASSWORD);
  });
});

describe('no open reset', () => {
  it.each(['opening', 'saving', 'resending'])(
    'found while %s: back to the form, with the email and a message',
    async (moment) => {
      const gone = failure(404, { code: 'NOT_FOUND' });
      if (moment === 'opening') server.openCode.mockImplementation(gone);
      server.verify.mockImplementation(gone);
      server.resend.mockImplementation(gone);
      const { user, router } = openPage({ pathname: CODE, state: { email: EMAIL } });
      if (moment === 'saving') {
        await fillIn(user);
        await user.click(await button('Save and sign in'));
      }
      if (moment === 'resending') await user.click(await button('Resend the code'));

      expect((await screen.findByRole('alert')).textContent).toBe(ENDED);
      expect(router.state.location.pathname).toBe(FORM);
      expect((await field('Email')).value).toBe(EMAIL);

      // The answer to the next try takes its place.
      server.start.mockImplementation(offline);
      await user.click(await button('Send the code'));
      expect(await screen.findByText(GENERIC)).toBeTruthy();
      expect(screen.queryByText(ENDED)).toBeNull();
    },
  );

  it('has the message in Arabic too', async () => {
    server.openCode.mockImplementation(failure(404, { code: 'NOT_FOUND' }));
    openPage(CODE, 'ar');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'انتهت محاولة إعادة التعيين هذه. ابدأ من جديد.',
    );
  });
});

describe('who sees the pages', () => {
  it.each([FORM, CODE])('%s sends somebody who is signed in to their first page', async (path) => {
    server.me.mockImplementation(success({ user: USER }));
    const { router } = openPage(path);
    await pathIs(router, '/start');
  });
});

describe('after the reset', () => {
  /** The code page in one tab, while the server signs `person` in when the code is sent. */
  function openResetTab(
    browser: ReturnType<typeof createTestServer>,
    person: UserResponse['user'],
    state: unknown = null,
  ) {
    browser.signedIn = undefined;
    browser.next.set('GET /api/auth/password-reset', open({ email: person.email }));
    browser.next.set('POST /api/auth/password-reset/verify', () => {
      browser.signedIn = person;
      return success({ user: person })();
    });
    return openTab({ pathname: CODE, state });
  }

  async function save(tab: ReturnType<typeof openTab>) {
    await fillIn(tab.user);
    await tab.user.click(await button('Save and sign in'));
  }

  it('opens the page that they wanted before', async () => {
    const browser = createTestServer();
    const nasaq = browser.addCompany('Nasaq', [[browser.sara, 'ceo']]);
    const path = companyPath(nasaq, '/profile');
    const tab = openResetTab(browser, browser.sara, { returnTo: { path } });
    await save(tab);
    await tab.pathIs(path);
  });

  it('not the page where the session of somebody else ended', async () => {
    const browser = createTestServer();
    const nasaq = browser.addCompany('Nasaq', [[browser.sara, 'ceo']]);
    const other = browser.addCompany('Other', [[browser.omar, 'ceo']]);
    const returnTo = { path: companyPath(nasaq, '/profile'), userId: browser.sara.id };
    const tab = openResetTab(browser, browser.omar, { returnTo });
    await save(tab);
    await tab.pathIs(companyPath(other));
  });

  it('a tab of somebody else changes at once, and keeps nothing of theirs', async () => {
    const browser = createTestServer();
    browser.addCompany('Nasaq', [[browser.sara, 'ceo']]);
    browser.addCompany('Other', [[browser.omar, 'ceo']]);
    const resetTab = openResetTab(browser, browser.omar);
    await field('Code');
    // Sara signs in from another tab, which stays open.
    browser.signedIn = browser.sara;
    const tabOfSara = openTab('/');
    await screen.findByRole('heading', { name: 'Welcome to Nasaq' });

    await save(resetTab);
    await waitFor(() => {
      expect(tabOfSara.queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(browser.omar);
    });
    await waitFor(() => {
      expect(document.body.textContent).not.toContain('Welcome to Nasaq');
    });
    const loaded = tabOfSara.queryClient.getQueryCache().getAll();
    expect(JSON.stringify(loaded.map(({ state }) => state.data))).not.toMatch(/Nasaq|Sara/);
  });
});
