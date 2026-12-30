import {
  openCodeResponseSchema,
  signInResponseSchema,
  signOutResponseSchema,
  userResponseSchema,
} from '@loopline/shared';
import { verify } from '@node-rs/argon2';
import { eq, isNull, sql } from 'drizzle-orm';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  emails,
  sessions,
  signInAttempts,
  trustedDevices,
  users,
  verificationCodes,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { AppError } from '../../errors.ts';
import { codeIn, inAuthWorld, OTHER, SARA, wrong, type World } from './auth-test-world.ts';
import { hashPassword } from './password-crypto.ts';
import { hashToken } from './token-crypto.ts';

// The real functions, but the tests can count the calls and step in between.
vi.mock('@node-rs/argon2', { spy: true });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const SIGN_IN = '/api/auth/sign-in';
const VERIFY = '/api/auth/sign-in/verify';
const RESEND = '/api/auth/sign-in/resend';
const ME = '/api/auth/me';
const SIGN_OUT = '/api/auth/sign-out';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const LOGIN = { email: SARA.email, password: SARA.password };
const INVALID = { status: 401, code: 'INVALID_CREDENTIALS' };

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  vi.clearAllMocks();
});

const inWorld = (run: (world: World) => Promise<void>, options?: { secureCookies: boolean }) =>
  inAuthWorld(database, run, options);

type CookieName = 'loopline_session' | 'loopline_device' | 'loopline_sign_in' | 'loopline_sign_up';

/** Keeps its cookies between requests, as a real browser does. */
class Browser {
  readonly cookies = new Map<string, string>();
  readonly #app: Express;

  constructor(app: Express) {
    this.#app = app;
  }

  async post(path: string, body: object = {}): Promise<Response> {
    return this.#keep(await request(this.#app).post(path).set('Cookie', this.#header()).send(body));
  }

  async get(path: string): Promise<Response> {
    return this.#keep(await request(this.#app).get(path).set('Cookie', this.#header()));
  }

  cookie(name: CookieName): string {
    const value = this.cookies.get(name);
    if (value === undefined) throw new Error(`the browser has no ${name}`);
    return value;
  }

  #header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  #keep(res: Response): Response {
    for (const { name, value } of setCookies(res)) {
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }
}

function setCookies(res: Response): { name: string; value: string; settings: string[] }[] {
  const lines = (res.headers['set-cookie'] ?? []) as string[];
  return lines.map((line) => {
    const [pair = '', ...settings] = line.split('; ');
    const at = pair.indexOf('=');
    return { name: pair.slice(0, at), value: pair.slice(at + 1), settings };
  });
}

function errorOf(res: Response): unknown {
  const { requestId, ...error } = (res.body as { error: Record<string, unknown> }).error;
  expect(requestId).toBe(res.headers['x-request-id']);
  return { status: res.status, ...error };
}

/** Signs up in a new browser, which is then signed in and known. */
async function signedUp(world: World, input = SARA, browser = new Browser(world.app)) {
  await browser.post('/api/auth/sign-up', input);
  const res = await browser.post('/api/auth/sign-up/verify', { code: codeIn(world.sent.at(-1)) });
  expect(res.status).toBe(200);
  return browser;
}

/** Passes the password step in a new browser. */
async function waitingForCode(world: World, browser = new Browser(world.app), login = LOGIN) {
  const res = await browser.post(SIGN_IN, login);
  expect(res.body).toMatchObject({ status: 'code_required' });
  return { browser, code: codeIn(world.sent.at(-1)) };
}

const meStatus = async (browser: Browser) => (await browser.get(ME)).status;

describe('INVALID_CREDENTIALS', () => {
  /** All that a browser can see of an answer. */
  function visible(res: Response): unknown {
    // The ETag is a hash of the body, so the random request id changes it too.
    const {
      'x-request-id': requestId,
      date,
      etag,
      ...headers
    } = res.headers as Record<string, string>;
    expect([date, etag]).not.toContain(undefined);
    return { status: res.status, headers, body: res.text.replace(requestId ?? '', '<id>') };
  }

  it('is the same answer, after the same work, in every failed case', async () => {
    await inWorld(async (world) => {
      const known = await signedUp(world);
      await database.db
        .insert(users)
        .values({ email: 'google@example.com', name: 'No password', locale: 'en' });
      const sentBefore = world.sent.length;

      const cases = [
        { email: 'nobody@example.com', password: SARA.password },
        { email: SARA.email, password: 'not the password' },
        { email: SARA.email, password: 'x' },
        { email: 'google@example.com', password: SARA.password },
      ];
      const seen: unknown[] = [];
      for (const login of cases) {
        // A browser that nobody used, and one that knows Sara.
        for (const browser of [new Browser(world.app), known]) {
          vi.mocked(verify).mockClear();
          const res = await browser.post(SIGN_IN, login);
          expect(errorOf(res)).toEqual(INVALID);
          expect(setCookies(res)).toEqual([]);
          seen.push(visible(res));

          // One slow check, and as slow for nobody's password as for a real one.
          const hashes = vi.mocked(verify).mock.calls.map(([stored]) => stored);
          expect(hashes).toEqual([
            expect.stringMatching(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/) as unknown,
          ]);
        }
      }
      for (const one of seen) expect(one).toEqual(seen[0]);

      expect(world.sent).toHaveLength(sentBefore);
      expect(await database.db.$count(signInAttempts)).toBe(0);
      expect(await database.db.$count(sessions)).toBe(1);
    });
  });

  it('a password that was changed while the old one was being checked', async () => {
    await inWorld(async (world) => {
      const known = await signedUp(world);
      const passwordHash = await hashPassword('a completely new one');
      for (const browser of [known, new Browser(world.app)]) {
        const before = await database.db.select().from(users);
        vi.mocked(verify).mockImplementationOnce(async () => {
          await database.db.update(users).set({ passwordHash });
          return true;
        });
        expect(errorOf(await browser.post(SIGN_IN, LOGIN))).toEqual(INVALID);
        await database.db.update(users).set({ passwordHash: before[0]?.passwordHash ?? null });
      }
      expect(await database.db.$count(sessions)).toBe(1);
      expect(await database.db.$count(signInAttempts)).toBe(0);
    });
  });
});

it('TOO_MANY_ATTEMPTS: over the limit the slow check does not even start', async () => {
  const limits = { wrongPasswordsPerEmail: { max: 1, windowMs: HOUR } };
  await inAuthWorld(
    database,
    async (world) => {
      await signedUp(world);
      for (const email of [SARA.email, 'nobody@example.com']) {
        const login = { email, password: 'not the password' };
        const browser = new Browser(world.app);
        expect(errorOf(await browser.post(SIGN_IN, login))).toEqual(INVALID);
        vi.mocked(verify).mockClear();
        expect(errorOf(await browser.post(SIGN_IN, { ...LOGIN, email }))).toEqual({
          status: 429,
          code: 'TOO_MANY_ATTEMPTS',
          retryAfterSeconds: 60 * 60,
        });
        expect(verify).not.toHaveBeenCalled();
      }
    },
    { limits },
  );
});

describe('VALIDATION', () => {
  it.each([
    ['email', 'not-an-email', 'invalid_format'],
    ['email', undefined, 'invalid_type'],
    ['password', '', 'too_small'],
    ['password', 'x'.repeat(129), 'too_big'],
    ['password', undefined, 'invalid_type'],
  ])('%s %j', async (path, value, rule) => {
    await inWorld(async ({ app }) => {
      const res = await new Browser(app).post(SIGN_IN, { ...LOGIN, [path]: value });
      expect(errorOf(res)).toEqual({ status: 400, code: 'VALIDATION', fields: [{ path, rule }] });
    });
  });

  it('a code that is not 6 digits does not count as a wrong attempt', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await waitingForCode(world);
      for (let n = 0; n < 6; n += 1) {
        const res = await browser.post(VERIFY, { code: '12345' });
        expect(errorOf(res)).toMatchObject({ status: 400, code: 'VALIDATION' });
      }
      expect((await browser.post(VERIFY, { code })).status).toBe(200);
    });
  });
});

describe('a new device', () => {
  it('has no session before the correct code, and is known after it', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const browser = new Browser(world.app);

      const started = await browser.post(SIGN_IN, LOGIN);
      expect([started.status, started.body]).toEqual([
        200,
        { status: 'code_required', resendInSeconds: 60 },
      ]);
      expect(signInResponseSchema.parse(started.body)).toEqual(started.body);
      expect([...browser.cookies.keys()]).toEqual(['loopline_sign_in']);
      expect(world.sent.at(-1)).toMatchObject({
        to: SARA.email,
        subject: 'Sign-in from a new device',
      });
      const code = codeIn(world.sent.at(-1));

      // The token of the attempt is not a session.
      browser.cookies.set('loopline_session', browser.cookie('loopline_sign_in'));
      expect(await meStatus(browser)).toBe(401);
      browser.cookies.delete('loopline_session');

      const failed = await browser.post(VERIFY, { code: wrong(code) });
      expect(errorOf(failed)).toEqual({ status: 400, code: 'CODE_INVALID' });
      expect(setCookies(failed)).toEqual([]);
      expect(await database.db.$count(sessions)).toBe(1);
      expect(await database.db.$count(trustedDevices)).toBe(1);

      const verified = await browser.post(VERIFY, { code });
      expect(verified.status).toBe(200);
      expect(userResponseSchema.parse(verified.body)).toEqual(verified.body);
      expect(verified.body).toMatchObject({ user: { name: 'Sara', email: SARA.email } });
      expect([...browser.cookies.keys()].sort()).toEqual(['loopline_device', 'loopline_session']);
      expect((await browser.get(ME)).body).toEqual(verified.body);
      expect(await database.db.$count(signInAttempts)).toBe(0);

      const again = await browser.post(SIGN_IN, LOGIN);
      expect(again.body).toEqual({ status: 'signed_in', ...(verified.body as object) });
    });
  });

  it('survives a refresh, and resends after 60 seconds', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await waitingForCode(world);
      const open = await browser.get(SIGN_IN);
      expect(open.body).toEqual({ email: SARA.email, resendInSeconds: 60, emailFailed: false });
      expect(openCodeResponseSchema.parse(open.body)).toEqual(open.body);

      world.advance(20_000);
      expect((await browser.get(SIGN_IN)).body).toMatchObject({ resendInSeconds: 40 });
      expect(errorOf(await browser.post(RESEND))).toEqual({
        status: 429,
        code: 'RESEND_TOO_SOON',
        retryAfterSeconds: 40,
      });
      world.advance(40_000);
      const resent = await browser.post(RESEND);
      expect([resent.status, resent.body]).toEqual([200, { resendInSeconds: 60 }]);

      const newest = codeIn(world.sent.at(-1));
      if (newest !== code) {
        expect(errorOf(await browser.post(VERIFY, { code }))).toMatchObject({
          code: 'CODE_INVALID',
        });
      }
      expect((await browser.post(VERIFY, { code: newest })).status).toBe(200);
    });
  });

  it('signing in again within 60 seconds sends nothing, in this browser or another', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await waitingForCode(world);
      const count = world.sent.length;
      world.advance(15_000);

      const other = new Browser(world.app);
      for (const one of [browser, other]) {
        const res = await one.post(SIGN_IN, LOGIN);
        expect(res.body).toEqual({ status: 'code_required', resendInSeconds: 45 });
      }
      expect(world.sent).toHaveLength(count);

      // The code belongs to the person, so it works in either browser, but only once.
      expect((await other.post(VERIFY, { code })).status).toBe(200);
      expect(errorOf(await browser.post(VERIFY, { code }))).toEqual({
        status: 400,
        code: 'CODE_EXPIRED',
      });
      expect(await meStatus(browser)).toBe(401);
      // After a used code there is no wait.
      expect((await browser.post(RESEND)).status).toBe(200);
      expect((await browser.post(VERIFY, { code: codeIn(world.sent.at(-1)) })).status).toBe(200);
    });
  });

  it('signing in again after 60 seconds replaces the code', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const first = await waitingForCode(world);
      world.advance(MINUTE);
      const second = await waitingForCode(world);
      if (first.code !== second.code) {
        const old = await first.browser.post(VERIFY, { code: first.code });
        expect(errorOf(old)).toMatchObject({ code: 'CODE_INVALID' });
      }
      expect((await first.browser.post(VERIFY, { code: second.code })).status).toBe(200);
    });
  });

  it('EMAIL_FAILED still sets the cookie, so trying again works at once', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const browser = new Browser(world.app);
      world.breakMail(true);
      expect(errorOf(await browser.post(SIGN_IN, LOGIN))).toEqual({
        status: 503,
        code: 'EMAIL_FAILED',
      });
      expect((await browser.get(SIGN_IN)).body).toMatchObject({
        resendInSeconds: 0,
        emailFailed: true,
      });
      expect(errorOf(await browser.post(RESEND))).toEqual({ status: 503, code: 'EMAIL_FAILED' });
      world.breakMail(false);
      expect((await browser.post(RESEND)).status).toBe(200);
      expect((await browser.post(VERIFY, { code: codeIn(world.sent.at(-1)) })).status).toBe(200);
    });
  });

  it('CODE_EXPIRED: after 10 minutes, and from the 5th wrong try on', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const expired = { status: 400, code: 'CODE_EXPIRED' };
      const late = await waitingForCode(world);
      world.advance(10 * MINUTE);
      expect(errorOf(await late.browser.post(VERIFY, { code: late.code }))).toEqual(expired);

      const { browser, code } = await waitingForCode(world);
      for (let n = 1; n <= 4; n += 1) {
        const res = await browser.post(VERIFY, { code: wrong(code, n) });
        expect(errorOf(res)).toMatchObject({ code: 'CODE_INVALID' });
      }
      expect(errorOf(await browser.post(VERIFY, { code: wrong(code, 5) }))).toEqual(expired);
      expect(errorOf(await browser.post(VERIFY, { code }))).toEqual(expired);
      expect(await meStatus(browser)).toBe(401);
    });
  });

  it('NOT_FOUND: no attempt, somebody’s sign-up, or an attempt after one hour', async () => {
    await inWorld(async (world) => {
      const { app } = world;
      await signedUp(world);
      const expectNotFound = async (browser: Browser) => {
        for (const res of [
          await browser.get(SIGN_IN),
          await browser.post(VERIFY, { code: '123456' }),
          await browser.post(RESEND),
        ]) {
          expect(errorOf(res)).toEqual({ status: 404, code: 'NOT_FOUND' });
        }
      };

      await expectNotFound(new Browser(app));
      for (const value of ['unknown', 'j:{"a":1}']) {
        const browser = new Browser(app);
        browser.cookies.set('loopline_sign_in', value);
        await expectNotFound(browser);
      }
      const signUp = new Browser(app);
      await signUp.post('/api/auth/sign-up', { ...OTHER, email: 'other@example.com' });
      signUp.cookies.set('loopline_sign_in', signUp.cookie('loopline_sign_up'));
      await expectNotFound(signUp);

      const { browser } = await waitingForCode(world);
      world.advance(HOUR - 1);
      expect((await browser.get(SIGN_IN)).status).toBe(200);
      world.advance(1);
      await expectNotFound(browser);
    });
  });

  it('deletes this person’s expired attempts, and nobody else’s', async () => {
    await inWorld(async (world) => {
      const omar = { ...OTHER, email: 'omar@example.com' };
      await signedUp(world);
      await signedUp(world, omar);
      await waitingForCode(world);
      await waitingForCode(world, new Browser(world.app), omar);
      world.advance(HOUR);
      const { browser } = await waitingForCode(world);

      const rows = await database.db.select().from(signInAttempts);
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.tokenHash)).toContain(
        hashToken(browser.cookie('loopline_sign_in')),
      );
    });
  });
});

describe('a known device', () => {
  it('needs no code, whatever the letter case of the email', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const count = world.sent.length;
      const device = browser.cookie('loopline_device');
      browser.cookies.delete('loopline_session');

      const res = await browser.post(SIGN_IN, { ...LOGIN, email: ' SARA@Example.com ' });
      expect(res.body).toMatchObject({ status: 'signed_in', user: { email: SARA.email } });
      expect(signInResponseSchema.parse(res.body)).toEqual(res.body);
      expect(await meStatus(browser)).toBe(200);
      expect(browser.cookie('loopline_device')).toBe(device);
      expect(world.sent).toHaveLength(count);
      expect(await database.db.$count(signInAttempts)).toBe(0);
    });
  });

  it('is a new one after a year without a sign-in, and each sign-in starts a new year', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const signIn = async () => (await browser.post(SIGN_IN, LOGIN)).body as unknown;
      world.advance(365 * DAY - 1);
      expect(await signIn()).toMatchObject({ status: 'signed_in' });
      world.advance(365 * DAY - 1);
      expect(await signIn()).toMatchObject({ status: 'signed_in' });
      // The browser would have dropped the cookie too, but the server does not rely on that.
      world.advance(365 * DAY);
      expect(await signIn()).toMatchObject({ status: 'code_required' });
    });
  });

  it('is known for each person alone', async () => {
    await inWorld(async (world) => {
      const omar = { ...OTHER, email: 'omar@example.com' };
      const sarasBrowser = await signedUp(world);
      await signedUp(world, omar);
      const res = await sarasBrowser.post(SIGN_IN, omar);
      expect(res.body).toMatchObject({ status: 'code_required' });
      // Sara stays signed in until Omar's code is right.
      expect((await sarasBrowser.get(ME)).body).toMatchObject({ user: { email: SARA.email } });
    });
  });

  it('two people take turns in one browser, each with one code', async () => {
    await inWorld(async (world) => {
      const omar = { ...OTHER, email: 'omar@example.com' };
      await signedUp(world, omar);
      const browser = await signedUp(world);
      const { code } = await waitingForCode(world, browser, omar);
      expect((await browser.post(VERIFY, { code })).status).toBe(200);

      const count = world.sent.length;
      for (const login of [LOGIN, omar, LOGIN, omar]) {
        const res = await browser.post(SIGN_IN, login);
        expect(res.body).toMatchObject({ status: 'signed_in', user: { email: login.email } });
      }
      expect(world.sent).toHaveLength(count);
    });
  });

  it('a sixth person pushes out the one who signed in longest ago', async () => {
    await inWorld(async (world) => {
      const people = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => ({
        ...SARA,
        email: `${name}@example.com`,
      }));
      const browser = new Browser(world.app);
      const [a, b, , , , f] = people;
      if (a === undefined || b === undefined || f === undefined) throw new Error('6 people');
      for (const person of people.slice(0, 5)) await signedUp(world, person, browser);
      // A signs in again, so now B is the oldest.
      expect((await browser.post(SIGN_IN, a)).body).toMatchObject({ status: 'signed_in' });
      await signedUp(world, f, browser);

      for (const person of people) {
        if (person === b) continue;
        expect((await browser.post(SIGN_IN, person)).body).toMatchObject({ status: 'signed_in' });
      }
      expect((await browser.post(SIGN_IN, b)).body).toMatchObject({ status: 'code_required' });
    });
  });
});

describe('the session that the browser already had', () => {
  it('ends only when the new sign-in succeeds, and other browsers keep theirs', async () => {
    await inWorld(async (world) => {
      const omar = { ...OTHER, email: 'omar@example.com' };
      const elsewhere = await signedUp(world);
      await signedUp(world, omar);
      const { browser, code } = await waitingForCode(world);
      await browser.post(VERIFY, { code });

      const copyOf = (one: Browser) => {
        const copy = new Browser(world.app);
        copy.cookies.set('loopline_session', one.cookie('loopline_session'));
        return copy;
      };
      const saras = copyOf(browser);
      await browser.post(SIGN_IN, { ...LOGIN, password: 'not the password' });
      const omars = await waitingForCode(world, browser, omar);
      await browser.post(VERIFY, { code: wrong(omars.code) });
      expect(await meStatus(saras)).toBe(200);

      // With a code, and somebody else's session.
      expect((await browser.post(VERIFY, { code: omars.code })).status).toBe(200);
      expect(await meStatus(saras)).toBe(401);

      // On a known device.
      const old = copyOf(browser);
      expect((await browser.post(SIGN_IN, omar)).status).toBe(200);
      expect(await meStatus(old)).toBe(401);
      expect(await meStatus(browser)).toBe(200);
      expect(await meStatus(elsewhere)).toBe(200);
    });
  });
});

describe('sign-ins at the same time', () => {
  const holdUser = {
    hold: (client: { query: (text: string) => Promise<unknown> }) =>
      client.query('select 1 from users for update'),
    waiting: '%from "users"%for update%',
  };

  function summary(results: PromiseSettledResult<unknown>[]): unknown[] {
    return results
      .map((result) => {
        if (result.status === 'fulfilled') return 'ok';
        const reason: unknown = result.reason;
        return reason instanceof AppError ? reason.code : reason;
      })
      .sort();
  }

  it('two new devices send one email, and its code works', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const count = world.sent.length;
      const start = async () => {
        const started = await world.signInService.startSignIn({ ...LOGIN, deviceTokens: [] });
        if (started.status !== 'code_required') throw new Error('the device is known');
        await started.send();
        return started.token;
      };
      const results = await meetAtLock(database.pool, { ...holdUser, calls: [start, start] });

      expect(summary(results)).toEqual(['ok', 'ok']);
      expect(world.sent).toHaveLength(count + 1);
      expect(await database.db.$count(signInAttempts)).toBe(2);
      for (const result of results) {
        if (result.status === 'rejected') continue;
        expect(await world.signInService.findOpenSignIn(result.value)).toMatchObject({
          email: SARA.email,
        });
      }
    });
  });

  it('one code sent twice creates one session and one device', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await waitingForCode(world);
      const token = browser.cookie('loopline_sign_in');
      const confirm = () => world.signInService.confirmSignIn({ token, code });
      const results = await meetAtLock(database.pool, { ...holdUser, calls: [confirm, confirm] });

      expect(summary(results)).toEqual(['CODE_EXPIRED', 'ok']);
      // One from the sign-up and one from here.
      for (const table of [sessions, trustedDevices]) {
        expect(await database.db.$count(table)).toBe(2);
      }
    });
  });

  it('one code in two browsers signs in one of them', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const first = await waitingForCode(world);
      const second = await waitingForCode(world);
      const calls = [first, second].map(({ browser }) => () => {
        const token = browser.cookie('loopline_sign_in');
        return world.signInService.confirmSignIn({ token, code: first.code });
      });
      const results = await meetAtLock(database.pool, { ...holdUser, calls });
      expect(summary(results)).toEqual(['CODE_EXPIRED', 'ok']);
    });
  });

  it('two sign-ins in one known browser leave each other’s new session open', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const start = () =>
        world.signInService.startSignIn({
          ...LOGIN,
          deviceTokens: [browser.cookie('loopline_device')],
          oldSessionToken: browser.cookie('loopline_session'),
        });
      const results = await meetAtLock(database.pool, { ...holdUser, calls: [start, start] });
      expect(summary(results)).toEqual(['ok', 'ok']);
      expect(await meStatus(browser)).toBe(401);
      expect(await database.db.$count(sessions, isNull(sessions.revokedAt))).toBe(2);
    });
  });

  it('an attempt that is cancelled while its code waits gives NOT_FOUND and keeps the code', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await waitingForCode(world);
      const token = browser.cookie('loopline_sign_in');
      const holder = await database.pool.connect();
      try {
        await holder.query('begin');
        await holder.query('select 1 from users for update');
        await holder.query('delete from sign_in_attempts');
        const confirming = world.signInService.confirmSignIn({ token, code });
        const result = expect(confirming).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await vi.waitFor(async () => {
          const { rows } = await database.pool.query(
            `select 1 from pg_stat_activity where datname = current_database()
               and wait_event_type = 'Lock' and query like $1`,
            [holdUser.waiting],
          );
          expect(rows).toHaveLength(1);
        });
        await holder.query('commit');
        await result;
      } finally {
        holder.release();
      }
      const used = await database.db
        .select({ usedAt: verificationCodes.usedAt })
        .from(verificationCodes)
        .where(eq(verificationCodes.purpose, 'new_device'));
      expect(used).toEqual([{ usedAt: null }]);
      expect(await database.db.$count(sessions)).toBe(1);
    });
  });
});

describe('cookies and secrets', () => {
  it.each([false, true])('sets and clears the cookies correctly (secure: %s)', async (secure) => {
    const settings = (maxAge: number) => [
      `Max-Age=${String(maxAge)}`,
      'Path=/',
      expect.stringMatching(/^Expires=/) as unknown,
      'HttpOnly',
      ...(secure ? ['Secure'] : []),
      'SameSite=Lax',
    ];
    const signedIn = [
      {
        name: 'loopline_session',
        value: expect.stringMatching(TOKEN) as unknown,
        settings: settings(30 * 24 * 60 * 60),
      },
      {
        name: 'loopline_device',
        value: expect.stringMatching(TOKEN) as unknown,
        settings: settings(365 * 24 * 60 * 60),
      },
      {
        name: 'loopline_sign_in',
        value: '',
        settings: expect.arrayContaining(['Expires=Thu, 01 Jan 1970 00:00:00 GMT']) as unknown,
      },
    ];

    await inWorld(
      async (world) => {
        await signedUp(world);
        const browser = new Browser(world.app);
        expect(setCookies(await browser.post(SIGN_IN, LOGIN))).toEqual([
          {
            name: 'loopline_sign_in',
            value: expect.stringMatching(TOKEN) as unknown,
            settings: settings(60 * 60),
          },
        ]);
        const verified = await browser.post(VERIFY, { code: codeIn(world.sent.at(-1)) });
        expect(setCookies(verified)).toEqual(signedIn);
        expect(setCookies(await browser.post(SIGN_IN, LOGIN))).toEqual(signedIn);
      },
      { secureCookies: secure },
    );
  });

  it('stores only hashes, and no secret reaches the log or an answer', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const answers: Response[] = [];
      const browser = new Browser(world.app);
      const mistyped = 'camel under the sun';
      answers.push(await browser.post(SIGN_IN, { ...LOGIN, password: mistyped }));
      answers.push(await browser.post(SIGN_IN, LOGIN));
      const attempt = browser.cookie('loopline_sign_in');
      const code = codeIn(world.sent.at(-1));
      answers.push(await browser.post(VERIFY, { code: wrong(code) }));

      const stored = async () =>
        JSON.stringify(
          (
            await database.db.execute(sql`
              select sign_in_attempts::text as row from sign_in_attempts
              union all select sessions::text from sessions
              union all select trusted_devices::text from trusted_devices
              union all select verification_codes::text from verification_codes
              union all select emails::text from emails`)
          ).rows,
        );
      const during = await stored();
      expect(during).toContain(hashToken(attempt));

      answers.push(await browser.post(VERIFY, { code }));
      answers.push(await browser.post(SIGN_IN, LOGIN));
      const tokens = [
        attempt,
        browser.cookie('loopline_session'),
        browser.cookie('loopline_device'),
      ];
      const rows = during + (await stored());
      for (const token of tokens) expect(rows).not.toContain(token);
      for (const password of [LOGIN.password, mistyped]) expect(rows).not.toContain(password);

      const bodies = answers.map((res) => res.text).join('\n');
      const hashes = tokens.map(hashToken);
      expect(world.log()).toContain(SIGN_IN);
      for (const secret of [...tokens, ...hashes, code, LOGIN.password, mistyped, 'argon2']) {
        expect(world.log()).not.toContain(secret);
        expect(bodies).not.toContain(secret);
      }
      expect(world.log()).not.toContain(SARA.email);
      const templates = await database.db.select({ template: emails.template }).from(emails);
      expect(templates).toContainEqual({ template: 'new_device_code' });
    });
  });
});

it('FORBIDDEN: a sign-in sent by another site does nothing', async () => {
  await inWorld(async (world) => {
    await signedUp(world);
    const count = world.sent.length;
    const res = await request(world.app)
      .post(SIGN_IN)
      .set('Sec-Fetch-Site', 'cross-site')
      .send(LOGIN);
    expect(errorOf(res)).toEqual({ status: 403, code: 'FORBIDDEN' });
    expect(setCookies(res)).toEqual([]);
    expect(world.sent).toHaveLength(count);
  });
});

describe('sign-out', () => {
  const revokedAt = async (token: string) => {
    const rows = await database.db
      .select({ revokedAt: sessions.revokedAt })
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)));
    expect(rows).toHaveLength(1);
    return rows[0]?.revokedAt;
  };

  function expectSignedOut(res: Response) {
    expect(res.status).toBe(200);
    expect(signOutResponseSchema.parse(res.body)).toEqual({});
    // Also the unfinished attempts, and not the device.
    expect(setCookies(res).map(({ name, value }) => [name, value])).toEqual([
      ['loopline_session', ''],
      ['loopline_sign_up', ''],
      ['loopline_sign_in', ''],
    ]);
  }

  it('closes the session of this browser only, also when the token was copied', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const { browser: elsewhere, code } = await waitingForCode(world);
      await elsewhere.post(VERIFY, { code });
      const somebody = await signedUp(world, { ...OTHER, email: 'omar@example.com' });
      const token = browser.cookie('loopline_session');

      expectSignedOut(await browser.post(SIGN_OUT));
      expect(browser.cookies.has('loopline_session')).toBe(false);
      expect(await revokedAt(token)).toEqual(new Date('2030-01-01T00:00:00.000Z'));
      browser.cookies.set('loopline_session', token);
      expect(errorOf(await browser.get(ME))).toEqual({ status: 401, code: 'UNAUTHENTICATED' });
      expect(await meStatus(elsewhere)).toBe(200);
      expect(await meStatus(somebody)).toBe(200);
    });
  });

  it('keeps the device known: the next sign-in needs no code', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const device = browser.cookie('loopline_device');
      await browser.post(SIGN_OUT);
      expect(browser.cookie('loopline_device')).toBe(device);
      expect((await browser.post(SIGN_IN, LOGIN)).body).toMatchObject({ status: 'signed_in' });
    });
  });

  it('is the same success when there is nothing to close', async () => {
    await inWorld(async (world) => {
      expectSignedOut(await new Browser(world.app).post(SIGN_OUT));
      for (const value of ['unknown', 'j:{"a":1}']) {
        const browser = new Browser(world.app);
        browser.cookies.set('loopline_session', value);
        expectSignedOut(await browser.post(SIGN_OUT));
      }

      const browser = await signedUp(world);
      const token = browser.cookie('loopline_session');
      await browser.post(SIGN_OUT);
      const first = await revokedAt(token);
      world.advance(MINUTE);
      // As when the first answer got lost.
      browser.cookies.set('loopline_session', token);
      expectSignedOut(await browser.post(SIGN_OUT));
      expect(await revokedAt(token)).toEqual(first);

      await browser.post(SIGN_IN, LOGIN);
      world.advance(30 * DAY);
      expect(await meStatus(browser)).toBe(401);
      expectSignedOut(await browser.post(SIGN_OUT));
    });
  });

  it('FORBIDDEN: another site cannot sign anybody out', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const res = await request(world.app)
        .post(SIGN_OUT)
        .set('Cookie', `loopline_session=${browser.cookie('loopline_session')}`)
        .set('Sec-Fetch-Site', 'cross-site');
      expect(errorOf(res)).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect(setCookies(res)).toEqual([]);
      expect(await meStatus(browser)).toBe(200);
    });
  });

  it('INTERNAL: keeps the cookies when the database fails, so trying again works', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const token = browser.cookie('loopline_session');
      vi.spyOn(database.db, 'transaction').mockRejectedValueOnce(new Error('no connection'));
      const failed = await browser.post(SIGN_OUT);
      expect(errorOf(failed)).toEqual({ status: 500, code: 'INTERNAL' });
      expect(setCookies(failed)).toEqual([]);
      expect(await meStatus(browser)).toBe(200);
      expect(world.log()).not.toContain(token);

      expectSignedOut(await browser.post(SIGN_OUT));
      expect(await revokedAt(token)).not.toBeNull();
    });
  });
});
