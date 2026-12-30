import type { ErrorResponse, OpenCodeResponse, UserResponse } from '@loopline/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';
import { createQueryClient } from './create-query-client.ts';
import { CURRENT_USER_KEY } from './session.ts';

const USER: UserResponse['user'] = {
  id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea',
  name: 'Sara',
  email: 'sara@example.com',
  locale: 'en',
  profileCompleted: false,
  companyId: null,
};
const STATE = { name: 'Sara', email: 'sara@example.com' };
const GENERIC = 'Something went wrong. Try again.';

type ErrorBody = Omit<ErrorResponse['error'], 'requestId'>;
type Answer = () => Promise<Response>;

const failure =
  (status: number, error: ErrorBody): Answer =>
  () =>
    Promise.resolve(Response.json({ error: { ...error, requestId: 'r' } }, { status }));
const success =
  (body: unknown): Answer =>
  () =>
    Promise.resolve(Response.json(body));
const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const open = (state: Partial<OpenCodeResponse> = {}) =>
  success({ email: STATE.email, resendInSeconds: 42, emailFailed: false, ...state });

/** The answers of the server. A test replaces the ones it is about. */
const server = {
  me: vi.fn<Answer>(),
  openSignUp: vi.fn<Answer>(),
  signUp: vi.fn<Answer>(),
  verify: vi.fn<Answer>(),
  resend: vi.fn<Answer>(),
};
let sentCodes: unknown[];

/** As the real server: whoever has just signed in is the answer to the next "who am I?". */
async function remember(answer: Promise<Response>): Promise<Response> {
  const response = await answer;
  const body = (await response.clone().json()) as object;
  if ('user' in body) server.me.mockImplementation(success({ user: body.user }));
  return response;
}

beforeEach(() => {
  // The clock moves only when a test moves it, except for the waiting inside Testing Library.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  sentCodes = [];
  for (const mock of Object.values(server)) mock.mockReset();
  server.me.mockImplementation(failure(401, { code: 'UNAUTHENTICATED' }));
  server.openSignUp.mockImplementation(open());
  server.signUp.mockImplementation(success({ resendInSeconds: 60 }));
  server.verify.mockImplementation(success({ user: USER }));
  server.resend.mockImplementation(success({ resendInSeconds: 60 }));
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    switch (`${init?.method ?? 'GET'} ${path}`) {
      case 'GET /api/auth/me':
        return server.me();
      case 'GET /api/auth/sign-up':
        return server.openSignUp();
      case 'POST /api/auth/sign-up':
        return server.signUp();
      case 'POST /api/auth/sign-up/verify':
        sentCodes.push(JSON.parse(init?.body as string));
        return remember(server.verify());
      case 'POST /api/auth/sign-up/resend':
        return server.resend();
      case 'GET /health':
        return Promise.resolve(Response.json({ status: 'ok', database: 'ok' }));
      default:
        throw new Error(`unexpected request to ${path}`);
    }
  });
});

afterEach(() => {
  vi.useRealTimers();
});

type PageOptions = { browser?: string; state?: typeof STATE | null };

function openPage({ browser = 'en', state = STATE }: PageOptions = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(routes, {
    initialEntries: [
      { pathname: '/sign-up', state },
      { pathname: '/sign-up/code', state },
    ],
    initialIndex: 1,
  });
  const queryClient = createQueryClient();
  render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
  return { user, router, queryClient };
}

const field = (label = 'Code') => screen.findByLabelText<HTMLInputElement>(label);
const button = (name: string) => screen.findByRole('button', { name });
const waits = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true';
const pathIs = (router: ReturnType<typeof openPage>['router'], path: string) =>
  waitFor(() => {
    expect(router.state.location.pathname).toBe(path);
  });

/** The texts that a screen reader reads together with the field. */
const describedBy = (input: HTMLInputElement) =>
  (input.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent);

describe('code page', () => {
  it.each([
    ['en', 'ltr', 'Enter the code', 'Code', 'Confirm', 'Resend the code in 0:42', '482915'],
    ['ar', 'rtl', 'أدخل الرمز', 'الرمز', 'تأكيد', 'إعادة إرسال الرمز بعد 0:42', '٤٨٢ ٩١٥'],
  ])(
    'a correct code signs the user in (%s)',
    async (browser, dir, title, label, confirm, resend, typed) => {
      const { user, router, queryClient } = openPage({ browser });
      const input = await field(label);
      expect(document.documentElement.dir).toBe(dir);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
      expect(document.title).toBe(`${title} · Loopline`);
      expect(waits(await button(resend))).toBe(true);
      expect(await button(confirm)).toBeTruthy();
      expect(input.dir).toBe('ltr');
      expect(document.activeElement).toBe(input);
      expect(describedBy(input).join()).toContain(STATE.email);

      await user.keyboard(`${typed}{Enter}`);
      await pathIs(router, '/');
      expect(sentCodes).toEqual([{ code: '482915' }]);
      expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(USER);

      // Back: the form's place in the history, which sends a signed-in user on. Never the code.
      const visited: string[] = [];
      router.subscribe((next) => visited.push(next.location.pathname));
      await act(() => router.navigate(-1));
      await pathIs(router, '/');
      expect(visited).toContain('/sign-up');
      expect(visited).not.toContain('/sign-up/code');
    },
  );

  it('an older "nobody is signed in" that arrives late does not win', async () => {
    let answerMe: (response: Response) => void = () => undefined;
    server.me.mockReturnValueOnce(
      new Promise((resolve) => {
        answerMe = resolve;
      }),
    );
    server.me.mockImplementation(success({ user: USER }));
    const { user, router, queryClient } = openPage();
    await field();
    await user.keyboard('482915{Enter}');
    await pathIs(router, '/');
    answerMe(await failure(401, { code: 'UNAUTHENTICATED' })());
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(queryClient.getQueryData(CURRENT_USER_KEY)).toEqual(USER);
  });

  it('says that it is checking, and a second click sends nothing', async () => {
    server.verify.mockReturnValue(new Promise(() => undefined));
    const { user } = openPage();
    await field();
    await user.keyboard('482915');
    const confirm = await button('Confirm');
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await user.click(await button('Checking…'));
    expect(sentCodes).toHaveLength(1);
  });

  it('works from the keyboard in the order it is read', async () => {
    server.openSignUp.mockImplementation(open({ resendInSeconds: 0 }));
    const { user } = openPage();
    await field();
    const order: (string | null | undefined)[] = [];
    for (let n = 0; n < 3; n += 1) {
      await user.tab();
      order.push(document.activeElement?.textContent);
    }
    expect(order).toEqual(['Confirm', 'Resend the code', 'Go back and change it']);
  });
});

describe('errors under the code', () => {
  it('incomplete: sends nothing, and typing removes the error', async () => {
    const { user } = openPage();
    const input = await field();
    await user.keyboard('4829{Enter}');
    await waitFor(() => {
      expect(describedBy(input)[0]).toBe('Enter all 6 digits.');
    });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(sentCodes).toEqual([]);

    await user.type(input, '1');
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });

  it('CODE_INVALID: the digits stay, and the error follows a language switch', async () => {
    server.verify.mockImplementation(failure(400, { code: 'CODE_INVALID' }));
    const { user } = openPage();
    const input = await field();
    await user.keyboard('482915');
    await user.click(await button('Confirm'));
    await waitFor(() => {
      expect(describedBy(input)[0]).toBe(
        'That code is not correct. Check the digits and try again.',
      );
    });
    expect(input.value).toBe('482915');
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(await button('العربية'));
    expect(describedBy(await field('الرمز'))[0]).toBe(
      'الرمز غير صحيح. تأكد من الأرقام وحاول مرة أخرى.',
    );
  });

  it('CODE_EXPIRED: a new code replaces Confirm, but only after the wait', async () => {
    server.openSignUp.mockImplementation(open({ resendInSeconds: 10 }));
    server.verify.mockImplementation(failure(400, { code: 'CODE_EXPIRED' }));
    const { user } = openPage();
    const input = await field();
    await user.keyboard('482915{Enter}');

    const sendNew = await screen.findByRole('button', { name: /^Send a new code in 0:/ });
    expect(describedBy(input)[0]).toBe('This code no longer works. Request a new one.');
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
    await user.click(sendNew);
    await user.type(input, '{Enter}');
    expect(server.resend).not.toHaveBeenCalled();
    expect(sentCodes).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    await user.click(await button('Send a new code'));
    await screen.findByText('We sent a new code.');
    expect(input.value).toBe('');
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(await button('Confirm')).toBeTruthy();
  });
});

describe('a new code', () => {
  it('counts down, then sends, empties the field and says so', async () => {
    const { user } = openPage();
    const input = await field();
    await user.keyboard('123');
    await user.click(await screen.findByRole('button', { name: /^Resend the code in 0:4/ }));
    expect(server.resend).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(42_000);
    });
    await user.click(await button('Resend the code'));
    const notice = await screen.findByText('We sent a new code.');
    expect(notice.closest('[role=status]')).not.toBeNull();
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(
      await screen.findByRole('button', { name: /^Resend the code in (1:00|0:59)$/ }),
    ).toBeTruthy();

    await user.keyboard('4');
    expect(screen.queryByText('We sent a new code.')).toBeNull();
  });

  it('says that it is sending, and a second click sends nothing', async () => {
    server.openSignUp.mockImplementation(open({ resendInSeconds: 0 }));
    server.resend.mockReturnValue(new Promise(() => undefined));
    openPage();
    const resend = await button('Resend the code');
    act(() => {
      fireEvent.click(resend);
      fireEvent.click(resend);
    });
    expect(waits(await button('Sending…'))).toBe(true);
    expect(server.resend).toHaveBeenCalledTimes(1);
  });

  it("RESEND_TOO_SOON: no error, only the server's time", async () => {
    server.openSignUp.mockImplementation(open({ resendInSeconds: 0 }));
    server.resend.mockImplementation(
      failure(429, { code: 'RESEND_TOO_SOON', retryAfterSeconds: 25 }),
    );
    const { user } = openPage();
    await user.click(await button('Resend the code'));
    expect(
      await screen.findByRole('button', { name: /^Resend the code in 0:2[45]$/ }),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('We sent a new code.')).toBeNull();
  });

  it('EMAIL_FAILED while resending: opens the "Try again" screen', async () => {
    server.openSignUp.mockImplementation(open({ resendInSeconds: 0 }));
    server.resend.mockImplementation(failure(503, { code: 'EMAIL_FAILED' }));
    const { user } = openPage();
    await user.click(await button('Resend the code'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We could not send the email. Try again in a moment.',
    );
    expect(screen.queryByLabelText('Code')).toBeNull();
  });
});

describe('the email could not be sent', () => {
  beforeEach(() => {
    server.openSignUp.mockImplementation(open({ resendInSeconds: 0, emailFailed: true }));
  });

  it('does not say "We sent", has no field, and trying again opens the field', async () => {
    const { user } = openPage();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We could not send the email. Try again in a moment.',
    );
    expect(screen.getByText(/We need to confirm/).textContent).toBe(
      'We need to confirm sara@example.com with a 6-digit code.',
    );
    expect(screen.queryByLabelText('Code')).toBeNull();

    await user.click(await button('Try again'));
    const input = await field();
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('We sent a new code.')).toBeTruthy();
  });

  it('trying again can fail in another way', async () => {
    server.resend.mockImplementation(
      failure(429, { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 3_600 }),
    );
    const { user } = openPage();
    await user.click(await button('Try again'));
    expect(await screen.findByText('Too many attempts. Try again in an hour.')).toBeTruthy();
    expect(await button('Try again')).toBeTruthy();
  });
});

describe('errors in the red box', () => {
  const tooMany = failure(429, { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 700 });

  it.each([
    ['TOO_MANY_ATTEMPTS', tooMany, 'Too many attempts. Try again in 12 minutes.'],
    ['INTERNAL', failure(500, { code: 'INTERNAL' }), GENERIC],
    ['no connection', offline, GENERIC],
  ])('%s: the form stays, for Confirm and for Resend', async (_name, answer, text) => {
    server.openSignUp.mockImplementation(open({ resendInSeconds: 0 }));
    server.verify.mockImplementationOnce(answer);
    server.resend.mockImplementationOnce(answer);
    const { user, router } = openPage();
    const input = await field();
    await user.keyboard('482915{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(input.value).toBe('482915');

    await user.click(await button('Resend the code'));
    await waitFor(() => {
      expect(server.resend).toHaveBeenCalledTimes(1);
    });
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(input.value).toBe('482915');

    // The old code still counts, so trying it again works.
    await user.click(await button('Confirm'));
    await pathIs(router, '/');
  });

  it('no connection while opening the page: offers to try again', async () => {
    server.openSignUp.mockImplementationOnce(offline);
    const { user } = openPage();
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    await user.click(await button('Try again'));
    expect(await field()).toBeTruthy();
  });
});

describe('no open sign-up', () => {
  const ENDED = 'This sign-up has ended. Fill in the form again.';
  const gone = failure(404, { code: 'NOT_FOUND' });

  it.each(['opening', 'confirming', 'resending'])(
    'found while %s: back to the form, with the name and email',
    async (moment) => {
      server.openSignUp.mockImplementation(open({ resendInSeconds: 0 }));
      if (moment === 'opening') server.openSignUp.mockImplementation(gone);
      server.verify.mockImplementation(gone);
      server.resend.mockImplementation(gone);
      const { user, router } = openPage();
      if (moment !== 'opening') await field();
      if (moment === 'confirming') await user.keyboard('482915{Enter}');
      if (moment === 'resending') await user.click(await button('Resend the code'));

      expect((await screen.findByRole('alert')).textContent).toBe(ENDED);
      expect(router.state.location.pathname).toBe('/sign-up');
      expect((await field('Name')).value).toBe('Sara');
      expect((await field('Email')).value).toBe(STATE.email);
      expect((await field('Password')).value).toBe('');

      // The text goes away once the form is sent, also when that fails.
      server.signUp.mockImplementation(offline);
      await user.type(await field('Password'), 'camel under the moon{Enter}');
      expect(await screen.findByText(GENERIC)).toBeTruthy();
      expect(screen.queryByText(ENDED)).toBeNull();
    },
  );

  it('somebody who is signed in goes to their first page instead', async () => {
    server.openSignUp.mockImplementation(gone);
    server.me.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return success({ user: USER })();
    });
    const { router } = openPage();
    const visited: string[] = [];
    router.subscribe((next) => visited.push(next.location.pathname));
    await pathIs(router, '/');
    expect(visited).toEqual(['/']);
  });
});

describe('changing the email', () => {
  it.each(['the link', 'the Back button'])(
    '%s keeps the name and email, but not the password',
    async (way) => {
      vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
      const router = createMemoryRouter(routes, { initialEntries: ['/sign-up'] });
      render(<App i18n={createI18n()} queryClient={createQueryClient()} router={router} />);
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
      await user.type(await field('Name'), 'Sara');
      await user.type(await field('Email'), STATE.email);
      await user.type(await field('Password'), 'camel under the moon{Enter}');
      await field();
      expect(router.state.location.state).toEqual(STATE);

      if (way === 'the link') {
        await user.click(screen.getByRole('link', { name: 'Go back and change it' }));
      } else {
        await act(() => router.navigate(-1));
      }
      expect((await field('Name')).value).toBe('Sara');
      expect((await field('Email')).value).toBe(STATE.email);
      expect((await field('Password')).value).toBe('');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('after opening the page in a new tab, the server still knows the email', async () => {
    const { user } = openPage({ state: null });
    await field();
    await user.click(screen.getByRole('link', { name: 'Go back and change it' }));
    expect((await field('Email')).value).toBe(STATE.email);
    expect((await field('Name')).value).toBe('');
  });
});
