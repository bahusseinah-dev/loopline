import {
  confirmPasswordResetRequestSchema,
  createCompanyRequestSchema,
  createInvitationRequestSchema,
  openInvitationRequestSchema,
  passwordResetRequestSchema,
  saveProfileRequestSchema,
  signInRequestSchema,
  signUpRequestSchema,
  type CompanyResponse,
  type ErrorResponse,
  type FormerMember,
  type Member,
  type ReceivedInvitation,
  type SentInvitation,
  type UserResponse,
} from '@loopline/shared';
import { render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, type InitialEntry } from 'react-router';
import { expect, vi } from 'vitest';
import { App } from '@/app.tsx';
import { createQueryClient } from '@/features/accounts/create-query-client.ts';
import { createI18n } from '@/i18n/index.ts';
import { routes } from '@/router.tsx';

type User = UserResponse['user'];
export type Answer = () => Promise<Response>;

const DAY_MS = 24 * 60 * 60 * 1_000;

/** Not the id of the account: a page that mixes them up has to fail. */
export const membershipId = (userId: string) => userId.replace(/^.{8}/, '01a2d000');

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

type TestInvitation = ReceivedInvitation & {
  token: string;
  email: string;
  companyId: string;
  /** Who sent it. */
  inviterId: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  endedAt: string | null;
};

/** What the invited person sees. Never `companyId` or the token. */
function received(one: TestInvitation): ReceivedInvitation {
  const { id, companyName, inviterName, message, role, teamName, expiresAt } = one;
  return { id, companyName, inviterName, message, role, teamName, expiresAt };
}

/** What the people who invite see. */
function sent(one: TestInvitation): SentInvitation {
  const { id, email, role, teamName, inviterName, status, expiresAt, endedAt } = one;
  const isExpired = status === 'pending' && Date.parse(expiresAt) <= Date.now();
  const shown = isExpired ? 'expired' : status;
  return { id, email, role, teamName, inviterName, status: shown, expiresAt, endedAt };
}

function created({ id, email, role, expiresAt }: TestInvitation) {
  return { id, email, role, teamId: null, expiresAt };
}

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
  const companies: {
    id: string;
    name: string;
    members: Map<string, CompanyResponse['role']>;
    /** The employees who may invite. */
    inviters: Set<string>;
    former: FormerMember[];
  }[] = [];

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
      const company = {
        id: id(100 + companies.length),
        name,
        members: new Map(),
        inviters: new Set<string>(),
        former: [],
      };
      companies.push(company);
      for (const [user, role] of members) {
        company.members.set(user.id, role);
        user.companyId = company.id;
        user.profileCompleted = true;
      }
      return company.id;
    },
    /** Into a company that exists, as `addCompany` for a new one. */
    joinCompany: (user: User, companyId: string, role: CompanyResponse['role']) => {
      companies.find((one) => one.id === companyId)?.members.set(user.id, role);
      user.companyId = companyId;
      user.profileCompleted = true;
    },
    /** Gives the permission to invite, or takes it away. */
    allowInviting: (user: User, companyId: string, allowed = true) => {
      const inviters = companies.find((one) => one.id === companyId)?.inviters;
      if (allowed) inviters?.add(user.id);
      else inviters?.delete(user.id);
    },
    /** Their newest other company opens from now on. */
    endMembership: (user: User, companyId: string) => {
      const company = companies.find((one) => one.id === companyId);
      const { id: userId, name, email } = user;
      company?.former.unshift({
        id: membershipId(userId),
        name,
        email,
        role: company.members.get(userId) ?? 'employee',
        endedAt: '2027-01-02T12:00:00.000Z',
      });
      company?.members.delete(userId);
      user.companyId = companies.findLast((one) => one.members.has(user.id))?.id ?? null;
    },
    invitations: [] as TestInvitation[],
    /** From somebody in this company, valid until this hour 6 days later. */
    invite: (email: string, companyId: string, details: Partial<TestInvitation> = {}) => {
      const n = server.invitations.length;
      const invitation: TestInvitation = {
        id: id(200 + n),
        token: `secret-token-${String(n)}`,
        email,
        companyId,
        companyName: companies.find((one) => one.id === companyId)?.name ?? '',
        inviterName: 'Sara Alahmad',
        message: null,
        role: 'employee',
        teamName: null,
        status: 'pending',
        inviterId: sara.id,
        endedAt: null,
        expiresAt: new Date(Date.now() + 6 * DAY_MS).toISOString(),
        ...details,
      };
      server.invitations.push(invitation);
      return invitation;
    },
    /** Everybody who has an account. */
    people: [sara, omar],
    /** By user. Nobody has any until a test says so. */
    specialties: new Map<string, Member['specialties']>(),
    addFormer: (companyId: string, name: string, details: Partial<FormerMember> = {}) => {
      const former = companies.find((one) => one.id === companyId)?.former;
      former?.push({
        id: id(500 + former.length),
        name,
        email: `${name.toLowerCase()}@example.com`,
        role: 'employee',
        endedAt: '2026-11-12T12:00:00.000Z',
        ...details,
      });
    },
    /** Somebody else with an account, in a company. */
    addMember: (companyId: string, name: string, role: CompanyResponse['role']) => {
      const user = person(10 + server.people.length, name);
      server.people.push(user);
      server.joinCompany(user, companyId, role);
      return user;
    },
    /** Called when a page scrolls something into view. */
    scrolled: vi.fn<() => void>(),
    companyNames: () => companies.map(({ name }) => name),
    requests: (request: string) => server.sent.filter((one) => one.request === request),
  };

  let newPerson: User | undefined;
  let resetting: User | undefined;

  /** In the order of the real server (D171). `invited` is undefined for everybody else. */
  function refusalOf(one: TestInvitation, invited: User | undefined): Answer | undefined {
    const company = companies.find(({ id: companyId }) => companyId === one.companyId);
    if (company && invited && company.members.has(invited.id)) {
      return failure(409, 'ALREADY_MEMBER', { company: { id: company.id, name: company.name } });
    }
    if (one.status === 'cancelled') return failure(409, 'INVITATION_CANCELLED');
    if (one.status !== 'pending') return failure(409, 'INVITATION_ALREADY_ANSWERED');
    if (Date.parse(one.expiresAt) <= Date.now()) return failure(409, 'INVITATION_EXPIRED');
    return undefined;
  }

  function answer(request: Sent): Promise<Response> {
    const ok = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));
    const user = server.signedIn;
    if (request.request === 'POST /api/auth/sign-out') {
      server.signedIn = undefined;
      return ok({});
    }
    if (request.request === 'POST /api/auth/sign-in') {
      const { email } = signInRequestSchema.parse(request.body);
      const person = server.people.find((one) => one.email === email);
      if (!person) return failure(401, 'INVALID_CREDENTIALS')();
      if (server.knownDevice) {
        server.signedIn = person;
        return ok({ status: 'signed_in', user: person });
      }
      server.waitingForCode = person;
      return ok({ status: 'code_required', resendInSeconds: 60 });
    }
    const waiting = server.waitingForCode;
    if (waiting && request.request === 'GET /api/auth/sign-in') {
      return ok({ email: waiting.email, resendInSeconds: 60, emailFailed: false });
    }
    if (waiting && request.request === 'POST /api/auth/sign-in/verify') {
      server.signedIn = waiting;
      server.waitingForCode = undefined;
      return ok({ user: waiting });
    }
    if (request.request === 'POST /api/auth/sign-up') {
      const { name, email } = signUpRequestSchema.parse(request.body);
      newPerson = { ...person(3, name), email };
      return ok({ resendInSeconds: 60 });
    }
    if (newPerson && request.request === 'GET /api/auth/sign-up') {
      return ok({ email: newPerson.email, resendInSeconds: 60, emailFailed: false });
    }
    if (newPerson && request.request === 'POST /api/auth/sign-up/verify') {
      server.people.push(newPerson);
      server.signedIn = newPerson;
      return ok({ user: newPerson });
    }
    if (request.request === 'POST /api/auth/password-reset') {
      const { email } = passwordResetRequestSchema.parse(request.body);
      resetting = server.people.find((one) => one.email === email);
      return ok({ resendInSeconds: 60 });
    }
    if (resetting && request.request === 'GET /api/auth/password-reset') {
      return ok({ email: resetting.email, resendInSeconds: 60, emailFailed: false });
    }
    if (resetting && request.request === 'POST /api/auth/password-reset/verify') {
      confirmPasswordResetRequestSchema.parse(request.body);
      server.signedIn = resetting;
      return ok({ user: resetting });
    }
    if (request.request === 'POST /api/received-invitations/open') {
      const { token } = openInvitationRequestSchema.parse(request.body);
      const found = server.invitations.find((one) => one.token === token);
      if (!found) return failure(404, 'NOT_FOUND')();
      const isInvited = user?.email === found.email;
      const over = refusalOf(found, isInvited ? user : undefined);
      if (over) return over();
      if (!user) {
        const hasAccount = server.people.some((one) => one.email === found.email);
        const { companyName, email } = found;
        return ok({ status: 'sign_in_first', companyName, email, hasAccount });
      }
      if (!isInvited) {
        return failure(403, 'INVITATION_EMAIL_MISMATCH', { invitedEmail: found.email })();
      }
      return ok({ status: 'ready', invitation: received(found) });
    }
    if (!user) return failure(401, 'UNAUTHENTICATED')();
    if (request.userId !== null && request.userId !== user.id)
      return failure(409, 'USER_CHANGED')();
    const [, invitationId, action] =
      /^POST \/api\/received-invitations\/([^/]+)\/(accept|decline)$/.exec(request.request) ?? [];
    if (invitationId !== undefined) {
      const found = server.invitations.find(
        (one) => one.id === invitationId && one.email === user.email,
      );
      if (!found) return failure(404, 'NOT_FOUND')();
      const over = refusalOf(found, user);
      if (over) return over();
      if (action === 'decline') {
        found.status = 'declined';
        return ok({});
      }
      found.status = 'accepted';
      const { companyId, companyName: name, role } = found;
      companies.find((one) => one.id === companyId)?.members.set(user.id, role);
      user.companyId = companyId;
      return ok({ user, company: { id: companyId, name, role, canInvite: role === 'ceo' } });
    }
    switch (request.request) {
      case 'GET /api/received-invitations': {
        const waiting = server.invitations.filter(
          (one) => one.email === user.email && !refusalOf(one, user),
        );
        return ok({ invitations: waiting.map(received) });
      }
      case 'GET /api/auth/me':
        return ok({ user });
      case 'GET /api/profile':
        return ok({ user, specialties: [] });
      case 'PUT /api/profile': {
        const { name, specialties } = saveProfileRequestSchema.parse(request.body);
        Object.assign(user, { name, profileCompleted: true });
        return ok({ user, specialties });
      }
      case 'POST /api/companies': {
        const { name } = createCompanyRequestSchema.parse(request.body);
        const { profileCompleted } = user;
        const companyId = server.addCompany(name, [[user, 'ceo']]);
        user.profileCompleted = profileCompleted;
        return ok({ user, company: { id: companyId, name, role: 'ceo', canInvite: true } }, 201);
      }
    }
    const company = companies.find((one) => one.id === request.companyId);
    const role = company?.members.get(user.id);
    if (!company || !role) return failure(403, 'NOT_A_MEMBER')();
    const canInvite = role === 'ceo' || company.inviters.has(user.id);
    if (request.request === 'GET /api/company')
      return ok({ id: company.id, name: company.name, role, canInvite });
    if (request.request === 'GET /api/members') {
      const active = [...company.members].map(([userId, memberRole]): Member => {
        const member = server.people.find((one) => one.id === userId);
        if (!member) throw new Error('a member has no account');
        return {
          id: membershipId(userId),
          name: member.name,
          email: member.email,
          role: memberRole,
          specialties: server.specialties.get(userId) ?? [],
          profileCompleted: member.profileCompleted,
          hasInvitePermission: memberRole === 'employee' && company.inviters.has(userId),
          isYou: userId === user.id,
        };
      });
      return ok({ active, former: company.former });
    }
    const [, changedId, allowing] =
      /^POST \/api\/members\/([^/]+)\/(allow|stop)-inviting$/.exec(request.request) ?? [];
    if (changedId !== undefined) {
      const found = [...company.members].find(([userId]) => membershipId(userId) === changedId);
      const isFormer = company.former.some((one) => one.id === changedId);
      if (!found && !isFormer) return failure(404, 'NOT_FOUND')();
      if (role !== 'ceo') return failure(403, 'FORBIDDEN')();
      if (found?.[1] !== 'employee') return failure(409, 'STALE_STATE')();
      const isAllowed = company.inviters.has(found[0]);
      if (allowing === 'allow' && isAllowed) return failure(409, 'ALREADY_GRANTED')();
      if (allowing === 'stop' && !isAllowed) return failure(409, 'STALE_STATE')();
      if (allowing === 'allow') company.inviters.add(found[0]);
      else company.inviters.delete(found[0]);
      return ok({});
    }
    const [, roleId, direction] =
      /^POST \/api\/members\/([^/]+)\/(promote|demote)$/.exec(request.request) ?? [];
    if (roleId !== undefined) {
      const found = [...company.members].find(([userId]) => membershipId(userId) === roleId);
      const isFormer = company.former.some((one) => one.id === roleId);
      if (!found && !isFormer) return failure(404, 'NOT_FOUND')();
      if (role !== 'ceo') return failure(403, 'FORBIDDEN')();
      const wanted = direction === 'promote' ? 'ceo' : 'employee';
      if (!found || found[1] === wanted) return failure(409, 'STALE_STATE')();
      const ceos = [...company.members.values()].filter((one) => one === 'ceo');
      if (wanted === 'employee' && ceos.length === 1) return failure(409, 'LAST_CEO')();
      company.members.set(found[0], wanted);
      company.inviters.delete(found[0]);
      return ok({});
    }
    const [, endedId] = /^POST \/api\/members\/([^/]+)\/end$/.exec(request.request) ?? [];
    if (endedId !== undefined) {
      const found = [...company.members].find(([userId]) => membershipId(userId) === endedId);
      const isFormer = company.former.some((one) => one.id === endedId);
      if (!found && !isFormer) return failure(404, 'NOT_FOUND')();
      if (role !== 'ceo') return failure(403, 'FORBIDDEN')();
      if (!found) return failure(409, 'STALE_STATE')();
      const person = server.people.find((one) => one.id === found[0]);
      if (!person) throw new Error('a member has no account');
      server.endMembership(person, company.id);
      return ok({});
    }
    if (request.request === 'POST /api/company/leave') {
      const ceos = [...company.members.values()].filter((one) => one === 'ceo');
      if (role === 'ceo' && ceos.length === 1) return failure(409, 'LAST_CEO')();
      server.endMembership(user, company.id);
      return ok({});
    }
    const own = server.invitations.filter(
      (one) => one.companyId === company.id && (role === 'ceo' || one.inviterId === user.id),
    );
    if (request.request === 'GET /api/invitations') {
      if (!canInvite) return failure(403, 'FORBIDDEN')();
      const all = [...own].reverse();
      const isOver = (one: TestInvitation) => one.status !== 'pending';
      const inOrder = [...all.filter((one) => !isOver(one)), ...all.filter(isOver)];
      return ok({ invitations: inOrder.map(sent) });
    }
    if (request.request === 'POST /api/invitations') {
      const {
        email,
        role: invitedRole,
        message,
      } = createInvitationRequestSchema.parse(request.body);
      if (!canInvite || (invitedRole === 'ceo' && role !== 'ceo')) {
        return failure(403, 'FORBIDDEN')();
      }
      const member = server.people.find((one) => one.email === email);
      if (member && company.members.has(member.id)) return failure(409, 'ALREADY_MEMBER')();
      const ofCompany = server.invitations.filter((one) => one.companyId === company.id);
      if (ofCompany.some((one) => one.email === email && sent(one).status === 'pending')) {
        return failure(409, 'INVITATION_PENDING')();
      }
      const saved = server.invite(email, company.id, {
        role: invitedRole,
        message: message === undefined || message === '' ? null : message,
        inviterId: user.id,
        inviterName: user.name,
        expiresAt: new Date(Date.now() + 7 * DAY_MS).toISOString(),
      });
      return ok(created(saved), 201);
    }
    const [, sentId, change] =
      /^POST \/api\/invitations\/([^/]+)\/(cancel|resend)$/.exec(request.request) ?? [];
    if (sentId !== undefined) {
      const found = server.invitations.find(
        (one) => one.id === sentId && one.companyId === company.id,
      );
      if (!found) return failure(404, 'NOT_FOUND')();
      const isOwn = own.includes(found);
      const isAllowed = change === 'cancel' || role === 'ceo' || found.role === 'employee';
      if (!canInvite || !isOwn || !isAllowed) return failure(403, 'FORBIDDEN')();
      if (found.status !== 'pending') return failure(409, 'STALE_STATE')();
      if (change === 'cancel') {
        Object.assign(found, { status: 'cancelled', endedAt: new Date().toISOString() });
        return ok({});
      }
      found.expiresAt = new Date(Date.now() + 7 * DAY_MS).toISOString();
      return ok(created(found));
    }
    const extra = server.extra.get(request.request);
    if (!extra) throw new Error(`unexpected request: ${request.request}`);
    return ok(extra(request));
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
  // jsdom has no layout, so it does not have this either.
  Element.prototype.scrollIntoView = server.scrolled;
  return server;
}

/** One tab. Two calls are two tabs of the same browser. */
export function openTab(path: InitialEntry, { browser = 'en', use = routes, strict = false } = {}) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([browser]);
  const router = createMemoryRouter(use, { initialEntries: [path] });
  const queryClient = createQueryClient();
  const app = <App i18n={createI18n()} queryClient={queryClient} router={router} />;
  // Strict: as `npm run dev`, where React runs every effect twice.
  const view = render(strict ? <StrictMode>{app}</StrictMode> : app);
  const pathIs = (expected: string) =>
    waitFor(() => {
      expect(router.state.location.pathname).toBe(expected);
    });
  return { user: userEvent.setup(), router, queryClient, view, pathIs };
}
