import {
  createCompanyRequestSchema,
  saveProfileRequestSchema,
  signInRequestSchema,
  type CompanyResponse,
  type ErrorResponse,
  type UserResponse,
} from '@loopline/shared';
import { render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, type InitialEntry } from 'react-router';
import { expect, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createQueryClient } from '@/features/accounts/create-query-client.ts';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';

type User = UserResponse['user'];
export type Answer = () => Promise<Response>;

const id = (n: number) => `01a2c3cb-f5a2-798a-93b0-${String(n).padStart(12, '0')}`;

export const failure =
  (
    status: number,
    code: ErrorResponse['error']['code'],
    details: Partial<ErrorResponse['error']> = {},
  ): Answer =>
  () =>
    Promise.resolve(Response.json({ error: { code, requestId: 'r', ...details } }, { status }));
export const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));

/** An answer that arrives when the test says so. */
export function held(answer: Answer) {
  let release: () => void = () => undefined;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { answer: () => waiting.then(answer), release };
}

export type Sent = {
  request: string;
  userId: string | null;
  companyId: string | null;
  body: unknown;
};

/**
 * As the real server: one session for the whole browser, the check of the user, and the check of
 * the membership in the company that a request names.
 */
export function createTestServer() {
  const person = (n: number, name: string): User => ({
    id: id(n),
    name,
    email: `${name.toLowerCase()}@example.com`,
    locale: 'en',
    profileCompleted: false,
    companyId: null,
  });
  const sara = person(1, 'Sara');
  const omar = person(2, 'Omar');
  const companies: { id: string; name: string; members: Map<string, CompanyResponse['role']> }[] =
    [];

  const server = {
    sara,
    omar,
    signedIn: sara as User | undefined,
    /** False: signing in needs the emailed code. */
    knownDevice: true,
    /** Who wrote a correct password and still needs the code. */
    waitingForCode: undefined as User | undefined,
    sent: [] as Sent[],
    /** Used once instead of the normal answer, by 'POST /api/companies' and so on. */
    next: new Map<string, Answer>(),
    /** Answers of a test for addresses that do not exist yet. They come after both checks. */
    extra: new Map<string, (sent: Sent) => unknown>(),
    addCompany: (name: string, members: [User, CompanyResponse['role']][]) => {
      const company = { id: id(100 + companies.length), name, members: new Map() };
      companies.push(company);
      for (const [user, role] of members) {
        company.members.set(user.id, role);
        user.companyId = company.id;
        user.profileCompleted = true;
      }
      return company.id;
    },
    /** Their newest other company opens from now on. */
    endMembership: (user: User, companyId: string) => {
      companies.find((one) => one.id === companyId)?.members.delete(user.id);
      user.companyId = companies.findLast((one) => one.members.has(user.id))?.id ?? null;
    },
    companyNames: () => companies.map(({ name }) => name),
    requests: (request: string) => server.sent.filter((one) => one.request === request),
  };

  function answer(sent: Sent): Promise<Response> {
    const ok = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));
    const user = server.signedIn;
    if (sent.request === 'POST /api/auth/sign-out') {
      server.signedIn = undefined;
      return ok({});
    }
    if (sent.request === 'POST /api/auth/sign-in') {
      const { email } = signInRequestSchema.parse(sent.body);
      const person = [sara, omar].find((one) => one.email === email);
      if (!person) return failure(401, 'INVALID_CREDENTIALS')();
      if (server.knownDevice) {
        server.signedIn = person;
        return ok({ status: 'signed_in', user: person });
      }
      server.waitingForCode = person;
      return ok({ status: 'code_required', resendInSeconds: 60 });
    }
    const waiting = server.waitingForCode;
    if (waiting && sent.request === 'GET /api/auth/sign-in') {
      return ok({ email: waiting.email, resendInSeconds: 60, emailFailed: false });
    }
    if (waiting && sent.request === 'POST /api/auth/sign-in/verify') {
      server.signedIn = waiting;
      server.waitingForCode = undefined;
      return ok({ user: waiting });
    }
    if (!user) return failure(401, 'UNAUTHENTICATED')();
    if (sent.userId !== null && sent.userId !== user.id) return failure(409, 'USER_CHANGED')();
    switch (sent.request) {
      case 'GET /api/auth/me':
        return ok({ user });
      case 'GET /api/profile':
        return ok({ user, specialties: [] });
      case 'PUT /api/profile': {
        const { name, specialties } = saveProfileRequestSchema.parse(sent.body);
        Object.assign(user, { name, profileCompleted: true });
        return ok({ user, specialties });
      }
      case 'POST /api/companies': {
        const { name } = createCompanyRequestSchema.parse(sent.body);
        const { profileCompleted } = user;
        const companyId = server.addCompany(name, [[user, 'ceo']]);
        user.profileCompleted = profileCompleted;
        return ok({ user, company: { id: companyId, name, role: 'ceo' } }, 201);
      }
    }
    const company = companies.find((one) => one.id === sent.companyId);
    const role = company?.members.get(user.id);
    if (!company || !role) return failure(403, 'NOT_A_MEMBER')();
    if (sent.request === 'GET /api/company')
      return ok({ id: company.id, name: company.name, role });
    const extra = server.extra.get(sent.request);
    if (!extra) throw new Error(`unexpected request: ${sent.request}`);
    return ok(extra(sent));
  }

  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    // Refuses a header that a real browser cannot send, too.
    const headers = new Headers(init.headers);
    const sent: Sent = {
      request: `${init.method ?? 'GET'} ${path}`,
      userId: headers.get('X-User-Id'),
      companyId: headers.get('X-Company-Id'),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    server.sent.push(sent);
    const once = server.next.get(sent.request);
    server.next.delete(sent.request);
    return once ? once() : answer(sent);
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
  return server;
}

/** One tab. Two calls are two tabs of the same browser. */
export function openTab(path: InitialEntry, { browser = 'en', use = routes } = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(use, { initialEntries: [path] });
  const queryClient = createQueryClient();
  const view = render(<App i18n={createI18n()} queryClient={queryClient} router={router} />);
  const pathIs = (expected: string) =>
    waitFor(() => {
      expect(router.state.location.pathname).toBe(expected);
    });
  return { user: userEvent.setup(), router, queryClient, view, pathIs };
}
