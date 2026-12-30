import type { ErrorResponse, UserResponse } from '@loopline/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';
import { createQueryClient } from './create-query-client.ts';

const SARA = { name: 'Sara', email: 'sara@example.com', password: 'camel under the moon' };
const USER: UserResponse['user'] = {
  id: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea',
  name: 'Sara',
  email: 'sara@example.com',
  locale: 'en',
  profileCompleted: false,
  companyId: null,
};

type ErrorBody = Omit<ErrorResponse['error'], 'requestId'>;

const failure = (status: number, error: ErrorBody) =>
  Response.json({ error: { ...error, requestId: 'r' } }, { status });

/** The answers of the server. A test replaces the ones it is about. */
const server = { me: vi.fn<() => Promise<Response>>(), signUp: vi.fn<() => Promise<Response>>() };
let sentBodies: unknown[];

beforeEach(() => {
  sentBodies = [];
  server.me.mockReset();
  server.signUp.mockReset();
  server.me.mockImplementation(() => Promise.resolve(failure(401, { code: 'UNAUTHENTICATED' })));
  server.signUp.mockImplementation(() => Promise.resolve(Response.json({ resendInSeconds: 60 })));
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    if (path === '/api/auth/me') return server.me();
    if (path === '/health') {
      return Promise.resolve(Response.json({ status: 'ok', database: 'ok' }));
    }
    if (path === '/api/auth/sign-up' && init?.method === undefined) {
      // The code page, which opens after the form.
      const { email } = SARA;
      return Promise.resolve(Response.json({ email, resendInSeconds: 60, emailFailed: false }));
    }
    if (path === '/api/auth/sign-up' && init?.method === 'POST') {
      sentBodies.push(JSON.parse(init.body as string));
      return server.signUp();
    }
    throw new Error(`unexpected request to ${path}`);
  });
});

function openPage(browser = 'en') {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(routes, { initialEntries: ['/sign-up'] });
  const queryClient = createQueryClient();
  render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  return { user: userEvent.setup(), router, queryClient };
}

type User = ReturnType<typeof openPage>['user'];

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const submit = () => screen.getByRole('button', { name: 'Create account' });

async function fillIn(user: User, values = SARA) {
  await user.type(field('Name'), values.name);
  await user.type(field('Email'), values.email);
  await user.type(field('Password'), values.password);
}

/** The text under a field that has an error, or undefined. */
function errorUnder(label: string): string | null | undefined {
  const input = field(label);
  if (input.getAttribute('aria-invalid') !== 'true') return undefined;
  return document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent;
}

/** An answer that arrives when the test says so. */
function later() {
  let answer: (response: Response) => void = () => undefined;
  const promise = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  return {
    promise,
    answer: (response: Response) => {
      answer(response);
    },
  };
}

describe('sign-up page', () => {
  it.each([
    ['en', 'ltr', ['Name', 'Email', 'Password'], 'Create account', 'Create your account'],
    ['ar', 'rtl', ['الاسم', 'الإيميل', 'كلمة المرور'], 'إنشاء الحساب', 'إنشاء حساب'],
  ] as const)(
    'sends the form and opens the code page (%s)',
    async (locale, dir, labels, button, title) => {
      const { user, router } = openPage(locale);
      expect(document.documentElement.dir).toBe(dir);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
      await waitFor(() => {
        expect(document.title).toBe(`${title} · Loopline`);
      });

      const [name, email, password] = labels;
      await user.type(field(name), ' Sara ');
      await user.type(field(email), SARA.email);
      await user.type(field(password), SARA.password);
      expect(screen.getByRole('button', { name: button })).toBeTruthy();
      await user.keyboard('{Enter}');

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/sign-up/code');
      });
      expect(sentBodies).toEqual([{ ...SARA, locale }]);
    },
  );

  it('links to the sign-in page', () => {
    openPage();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in');
  });

  it('EMAIL_FAILED: opens the code page too, because the sign-up is saved', async () => {
    server.signUp.mockResolvedValue(failure(503, { code: 'EMAIL_FAILED' }));
    const { user, router } = openPage();
    await fillIn(user);
    await user.click(submit());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sign-up/code');
    });
  });

  it('while sending, says so, and a second click sends nothing', async () => {
    const { promise, answer } = later();
    server.signUp.mockReturnValue(promise);
    const { user, router } = openPage();
    await fillIn(user);
    // Both before React draws the page again.
    act(() => {
      fireEvent.click(submit());
      fireEvent.click(submit());
    });

    const button = await screen.findByRole('button', { name: 'Creating account…' });
    await user.click(button);
    await user.type(field('Password'), '{Enter}');
    expect(sentBodies).toHaveLength(1);

    answer(Response.json({ resendInSeconds: 60 }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sign-up/code');
    });
  });

  it('forgets the password when the page closes', async () => {
    const { user, router, queryClient } = openPage();
    await fillIn(user);
    await user.click(submit());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sign-up/code');
    });
    await waitFor(() => {
      expect(queryClient.getMutationCache().getAll()).toEqual([]);
    });
  });
});

describe('field errors', () => {
  it('shows each one under its field, focuses the first, and sends nothing', async () => {
    const { user } = openPage();
    await user.type(field('Email'), 'sara@example');
    await user.type(field('Password'), 'short');
    await user.click(submit());

    await waitFor(() => {
      expect(errorUnder('Name')).toBe('Enter your name.');
    });
    expect(errorUnder('Email')).toBe('Enter a valid email, like name@example.com');
    expect(errorUnder('Password')).toBe('Use at least 8 characters.');
    expect(document.activeElement).toBe(field('Name'));
    expect(sentBodies).toEqual([]);

    // Correcting a field removes its error at once.
    await user.type(field('Name'), 'S');
    expect(errorUnder('Name')).toBeUndefined();
    expect(errorUnder('Email')).toBeDefined();
  });

  it('refuses a name and a password that are too long', async () => {
    const { user } = openPage();
    fireEvent.change(field('Name'), { target: { value: 'x'.repeat(101) } });
    await user.type(field('Email'), SARA.email);
    fireEvent.change(field('Password'), { target: { value: 'x'.repeat(129) } });
    await user.click(submit());
    await waitFor(() => {
      expect(errorUnder('Name')).toBe('Use 100 characters or fewer.');
    });
    expect(errorUnder('Password')).toBe('Use 128 characters or fewer.');
  });

  it("puts the server's error under its field, and it follows a language switch", async () => {
    server.signUp.mockResolvedValue(
      failure(400, { code: 'VALIDATION', fields: [{ path: 'password', rule: 'too_common' }] }),
    );
    const { user } = openPage();
    await fillIn(user, { ...SARA, password: 'password' });
    await user.click(submit());

    await waitFor(() => {
      expect(errorUnder('Password')).toBe(
        'This password is common and easy to guess. Choose another one.',
      );
    });
    expect(document.activeElement).toBe(field('Password'));
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'العربية' }));
    expect(errorUnder('كلمة المرور')).toBe('كلمة المرور هذه شائعة وسهلة التخمين. اختر غيرها.');
    expect(field('الاسم').value).toBe('Sara');
  });
});

describe('errors of the whole form', () => {
  it.each([
    [
      'TOO_MANY_ATTEMPTS',
      () => Promise.resolve(failure(429, { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 700 })),
      'Too many attempts. Try again in 12 minutes.',
    ],
    [
      'INTERNAL',
      () => Promise.resolve(failure(500, { code: 'INTERNAL' })),
      'Something went wrong. Try again.',
    ],
    [
      'VALIDATION without a field of ours',
      () =>
        Promise.resolve(
          failure(400, { code: 'VALIDATION', fields: [{ path: 'locale', rule: 'invalid_value' }] }),
        ),
      'Something went wrong. Try again.',
    ],
    [
      'no connection',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'Something went wrong. Try again.',
    ],
  ])('%s: keeps the form, and trying again works', async (_name, answer, text) => {
    server.signUp.mockImplementationOnce(answer);
    const { user, router } = openPage();
    await fillIn(user);
    await user.click(submit());

    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(field('Password').value).toBe(SARA.password);

    await user.click(submit());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sign-up/code');
    });
  });
});

describe('who sees the page', () => {
  it('somebody who is signed in goes to their first page', async () => {
    server.me.mockImplementation(() => Promise.resolve(Response.json({ user: USER })));
    const { router } = openPage();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/start');
    });
  });

  it('still works when the server cannot say who is signed in', async () => {
    server.me.mockRejectedValue(new TypeError('Failed to fetch'));
    const { user, router } = openPage();
    await fillIn(user);
    await user.click(submit());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sign-up/code');
    });
  });
});

describe('keyboard', () => {
  it('goes through the page in the order it is read', async () => {
    const { user } = openPage();
    const order: (string | null)[] = [];
    for (let n = 0; n < 9; n += 1) {
      await user.tab();
      const element = document.activeElement;
      order.push(
        element instanceof HTMLInputElement
          ? (element.labels?.[0]?.textContent ?? null)
          : (element?.textContent ?? null),
      );
    }
    expect(order).toEqual([
      'Skip to content',
      'Loopline',
      'العربية',
      'Name',
      'Email',
      'Password',
      'Show',
      'Create account',
      'Sign in',
    ]);
  });
});
