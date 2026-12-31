import { openCodeResponseSchema, userResponseSchema } from '@loopline/shared';
import { hash } from '@node-rs/argon2';
import { eq, isNull, sql } from 'drizzle-orm';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  emails,
  passwordResetAttempts,
  sessions,
  signInAttempts,
  trustedDevices,
  users,
  verificationCodes,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { AppError } from '../../errors.ts';
import { Browser, errorOf, setCookies, visible } from './auth-test-browser.ts';
import { codeIn, inAuthWorld, OTHER, SARA, wrong, type World } from './auth-test-world.ts';
import { hashToken } from './token-crypto.ts';

// The real functions, but the tests can count the calls and step in between.
vi.mock('@node-rs/argon2', { spy: true });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const RESET = '/api/auth/password-reset';
const VERIFY = '/api/auth/password-reset/verify';
const RESEND = '/api/auth/password-reset/resend';
const SIGN_IN = '/api/auth/sign-in';
const ME = '/api/auth/me';

const NEW_PASSWORD = 'a river behind the hill';
const NOBODY = 'nobody@example.com';
const OMAR = { ...OTHER, email: 'omar@example.com' };
const LOGIN = { email: SARA.email, password: SARA.password };
const NEW_LOGIN = { email: SARA.email, password: NEW_PASSWORD };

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

const inWorld = (
  run: (world: World) => Promise<void>,
  options?: Parameters<typeof inAuthWorld>[2],
) => inAuthWorld(database, run, options);

/** Signs up in a browser, which is then signed in and known. */
async function signedUp(world: World, input = SARA, browser = new Browser(world.app)) {
  await browser.post('/api/auth/sign-up', input);
  const res = await browser.post('/api/auth/sign-up/verify', { code: codeIn(world.sent.at(-1)) });
  expect(res.status).toBe(200);
  return browser;
}

/** Asks for a reset, and returns the browser and the emailed code. */
async function asked(world: World, email = SARA.email, browser = new Browser(world.app)) {
  expect((await browser.post(RESET, { email, locale: 'en' })).status).toBe(200);
  return { browser, code: codeIn(world.sent.at(-1)) };
}

const meStatus = async (browser: Browser) => (await browser.get(ME)).status;
const openSessions = () => database.db.$count(sessions, isNull(sessions.revokedAt));

describe('an email with and without an account', () => {
  /** Everything that somebody without the code can do, and what they see each time. */
  async function everything(world: World, email: string): Promise<[string, unknown, number][]> {
    const browser = new Browser(world.app);
    const seen: [string, unknown, number][] = [];
    const step = async (name: string, expected: string | number, send: () => Promise<Response>) => {
      vi.mocked(hash).mockClear();
      const res = await send();
      const code = (res.body as { error?: { code: string } }).error?.code;
      expect([name, code ?? res.status]).toEqual([name, expected]);
      const cookies = setCookies(res).map(({ name, value, settings }) => [
        name,
        value.length,
        settings.filter((one) => !one.startsWith('Expires=')),
      ]);
      const { headers, ...rest } = visible(res) as { headers: object };
      const others = Object.entries(headers).filter(([header]) => header !== 'set-cookie');
      // The slow work is a part of what they can see, as time.
      seen.push([name, { ...rest, others, cookies }, vi.mocked(hash).mock.calls.length]);
    };
    // The real code of the known email is never this one, or the test would find out here.
    const guess = (password = NEW_PASSWORD) =>
      browser.post(VERIFY, { code: wrongFor(world, email), password });
    const open = () => browser.get(RESET);

    await step('ask', 200, () => browser.post(RESET, { email, locale: 'en' }));
    await step('refresh', 200, open);
    await step('short password', 'VALIDATION', () => guess('short'));
    await step('common password', 'VALIDATION', () => guess('password123'));
    for (let n = 1; n <= 4; n += 1) await step(`wrong ${String(n)}`, 'CODE_INVALID', guess);
    await step('wrong 5', 'CODE_EXPIRED', guess);
    await step('wrong 6', 'CODE_EXPIRED', guess);
    await step('resend too soon', 'RESEND_TOO_SOON', () => browser.post(RESEND));

    world.advance(MINUTE);
    await step('resend', 200, () => browser.post(RESEND));
    await step('wrong after a resend', 'CODE_INVALID', guess);
    world.advance(10 * MINUTE);
    await step('after 10 minutes', 'CODE_EXPIRED', guess);
    await step('refresh after 10 minutes', 200, open);

    world.breakMail(true);
    await step('failed email', 'EMAIL_FAILED', () => browser.post(RESEND));
    await step('refresh after a failed email', 200, open);
    await step('wrong after a failed email', 'CODE_INVALID', guess);
    const second = new Browser(world.app);
    await step('ask, failed', 'EMAIL_FAILED', () => second.post(RESET, { email, locale: 'en' }));
    world.breakMail(false);

    for (let n = 3; n <= 5; n += 1) {
      await step(`email ${String(n)}`, 200, () => browser.post(RESEND));
      world.advance(MINUTE);
    }
    await step('too many resends', 'TOO_MANY_ATTEMPTS', () => browser.post(RESEND));
    await step('too many requests', 'TOO_MANY_ATTEMPTS', () =>
      new Browser(world.app).post(RESET, { email, locale: 'en' }),
    );

    world.advance(HOUR);
    await step('refresh after an hour', 'NOT_FOUND', open);
    await step('code after an hour', 'NOT_FOUND', guess);
    await step('resend after an hour', 'NOT_FOUND', () => browser.post(RESEND));
    return seen;
  }

  function wrongFor(world: World, email: string): string {
    const last = world.sent.findLast(({ to }) => to.toLowerCase() === email.toLowerCase());
    return /^[0-9]{6}$/m.test(last?.text ?? '') ? wrong(codeIn(last)) : '123456';
  }

  it('see the same answers after the same slow work, in every step', async () => {
    const results: [string, unknown, number][][] = [];
    for (const registered of [true, false]) {
      await inWorld(async (world) => {
        // In other letters than the account, which the answers must not correct.
        const email = 'SARA@Example.com';
        if (registered) await signedUp(world);
        const before = world.sent.length;
        results.push(await everything(world, email));
        // One email each time, so waiting for the mail server takes as long.
        expect(world.sent).toHaveLength(before + 5);
        const subjects = new Set(world.sent.slice(before).map(({ subject }) => subject));
        expect([...subjects]).toEqual([
          registered ? 'Reset your Loopline password' : 'No Loopline account with this email',
        ]);
      });
    }

    const [known, unknown] = results;
    expect(known).toEqual(unknown);
    expect(JSON.stringify(known)).toContain('SARA@Example.com');
    expect(JSON.stringify(known)).not.toContain(SARA.email);

    // The new password is hashed for every code that is checked, right or wrong, and only then.
    const hashed = known
      ?.filter(([, , count]) => count > 0)
      .map(([name, , count]) => [name, count]);
    expect(hashed).toEqual(
      [
        'wrong 1',
        'wrong 2',
        'wrong 3',
        'wrong 4',
        'wrong 5',
        'wrong 6',
        'wrong after a resend',
        'after 10 minutes',
        'wrong after a failed email',
      ].map((name) => [name, 1]),
    );
  });

  it('a stranger with an open request does not notice that the owner reset the password', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const stranger = await asked(world);
      const owner = await asked(world);
      const look = async () => {
        const { browser, code } = stranger;
        const guess = await browser.post(VERIFY, { code: wrong(code), password: NEW_PASSWORD });
        return [visible(await browser.get(RESET)), visible(guess)];
      };
      const before = await look();
      const body = { code: owner.code, password: NEW_PASSWORD };
      expect((await owner.browser.post(VERIFY, body)).status).toBe(200);
      expect(await look()).toEqual(before);

      // But the code of that request does not work any more.
      const late = { code: stranger.code, password: 'somebody else wants in' };
      expect(errorOf(await stranger.browser.post(VERIFY, late))).toEqual({
        status: 400,
        code: 'CODE_INVALID',
      });
      expect((await owner.browser.post(SIGN_IN, NEW_LOGIN)).status).toBe(200);
    });
  });

  it('CODE_EXPIRED: somebody guesses a code that was sent to nobody', async () => {
    await inWorld(async (world) => {
      const browser = new Browser(world.app);
      await browser.post(RESET, { email: NOBODY, locale: 'ar' });
      expect(world.sent.at(-1)).toMatchObject({
        to: NOBODY,
        subject: 'لا يوجد حساب في Loopline بهذا الإيميل',
      });
      // As lucky as nobody is: the code of an email that has an account replaces the unknown one.
      await signedUp(world);
      const { code } = await asked(world);
      const token = browser.cookie('loopline_password_reset');
      await database.db.execute(sql`
        update password_reset_attempts set token_hash = 'moved' where email = ${NOBODY}`);
      await database.db.execute(sql`
        update password_reset_attempts set email = ${NOBODY}, token_hash = ${hashToken(token)}
        where email = ${SARA.email}`);

      const count = world.sent.length;
      const res = await browser.post(VERIFY, { code, password: NEW_PASSWORD });
      expect(errorOf(res)).toEqual({ status: 400, code: 'CODE_EXPIRED' });
      expect(setCookies(res)).toEqual([]);
      expect(world.sent).toHaveLength(count);
      expect(await openSessions()).toBe(1);
    });
  });
});

describe('the correct code', () => {
  it('sets the new password and signs this browser in', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await asked(world, 'SARA@example.com');
      const open = await browser.get(RESET);
      expect(openCodeResponseSchema.parse(open.body)).toEqual(open.body);
      expect([...browser.cookies.keys()]).toEqual(['loopline_password_reset']);

      const res = await browser.post(VERIFY, { code, password: NEW_PASSWORD });
      expect(res.status).toBe(200);
      expect(userResponseSchema.parse(res.body)).toEqual(res.body);
      expect(res.body).toMatchObject({ user: { email: SARA.email } });
      expect([...browser.cookies.keys()].sort()).toEqual(['loopline_device', 'loopline_session']);
      expect((await browser.get(ME)).body).toEqual(res.body);

      const old = await browser.post(SIGN_IN, LOGIN);
      expect(errorOf(old)).toEqual({ status: 401, code: 'INVALID_CREDENTIALS' });
      // Known again, so no code.
      expect((await browser.post(SIGN_IN, NEW_LOGIN)).body).toMatchObject({ status: 'signed_in' });
    });
  });

  it('closes every session, and forgets every device and unfinished sign-in of this user', async () => {
    await inWorld(async (world) => {
      const known = await signedUp(world);
      const waiting = new Browser(world.app);
      await waiting.post(SIGN_IN, LOGIN);
      const signInCode = codeIn(world.sent.at(-1));

      const { browser, code } = await asked(world);
      await browser.post(VERIFY, { code, password: NEW_PASSWORD });

      expect(await meStatus(known)).toBe(401);
      expect((await known.post(SIGN_IN, NEW_LOGIN)).body).toMatchObject({
        status: 'code_required',
      });
      const late = await waiting.post(`${SIGN_IN}/verify`, { code: signInCode });
      expect(errorOf(late)).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(await meStatus(browser)).toBe(200);
      expect(await openSessions()).toBe(1);
    });
  });

  it('leaves other people alone, also in the same browser', async () => {
    await inWorld(async (world) => {
      const shared = await signedUp(world, OMAR);
      const another = await signedUp(world, { ...OTHER, email: 'another@example.com' });
      await signedUp(world, SARA, shared);
      // Omar signs in again, so now it is his session that Sara's reset replaces.
      expect((await shared.post(SIGN_IN, OMAR)).body).toMatchObject({ status: 'signed_in' });
      const omarsSession = new Browser(world.app);
      omarsSession.cookies.set('loopline_session', shared.cookie('loopline_session'));

      const { code } = await asked(world, SARA.email, shared);
      expect(await meStatus(omarsSession)).toBe(200);
      expect((await shared.post(VERIFY, { code, password: NEW_PASSWORD })).status).toBe(200);

      expect((await shared.get(ME)).body).toMatchObject({ user: { email: SARA.email } });
      expect(await meStatus(omarsSession)).toBe(401);
      expect(await meStatus(another)).toBe(200);
      // Omar's password and his known device still work here, and so does Sara's new one.
      for (const login of [OMAR, NEW_LOGIN, OMAR]) {
        expect((await shared.post(SIGN_IN, login)).body).toMatchObject({ status: 'signed_in' });
      }
    });
  });

  it('gives an account without a password its first one', async () => {
    await inWorld(async (world) => {
      await database.db.insert(users).values({ email: SARA.email, name: 'Sara', locale: 'en' });
      const { browser, code } = await asked(world);
      expect((await browser.post(VERIFY, { code, password: NEW_PASSWORD })).status).toBe(200);
      expect((await browser.post(SIGN_IN, NEW_LOGIN)).body).toMatchObject({ status: 'signed_in' });
    });
  });

  it('works while too many wrong passwords block the account', async () => {
    const limits = { wrongPasswordsPerEmail: { max: 1, windowMs: HOUR } };
    await inWorld(
      async (world) => {
        await signedUp(world);
        const guess = { ...LOGIN, password: 'not the password' };
        for (const status of [401, 429]) {
          expect((await new Browser(world.app).post(SIGN_IN, guess)).status).toBe(status);
        }
        const { browser, code } = await asked(world);
        expect((await browser.post(VERIFY, { code, password: NEW_PASSWORD })).status).toBe(200);
      },
      { limits },
    );
  });

  it('EMAIL_FAILED still sets the cookie, and works once the email arrives', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const browser = new Browser(world.app);
      world.breakMail(true);
      const failed = await browser.post(RESET, { email: SARA.email, locale: 'en' });
      expect(errorOf(failed)).toEqual({ status: 503, code: 'EMAIL_FAILED' });
      world.breakMail(false);
      expect((await browser.post(RESEND)).status).toBe(200);
      const body = { code: codeIn(world.sent.at(-1)), password: NEW_PASSWORD };
      expect((await browser.post(VERIFY, body)).status).toBe(200);
      expect(errorOf(await browser.post(VERIFY, body))).toEqual({ status: 404, code: 'NOT_FOUND' });
    });
  });
});

describe('the "password changed" email', () => {
  it('leaves only after everything is saved, to the owner in their language', async () => {
    await inWorld(async (world) => {
      await signedUp(world, { ...SARA, locale: 'ar' });
      const { browser, code } = await asked(world);
      const [before] = await database.db.select().from(users);

      // Another connection, so it sees only what was committed.
      const atSending: unknown[] = [];
      world.beforeSend(async () => {
        const [user] = await database.db.select().from(users);
        const rows = await database.db
          .select({ status: emails.status })
          .from(emails)
          .where(eq(emails.template, 'password_changed'));
        const locks = await database.pool.query(`select 1 from users for update nowait`);
        atSending.push([
          user?.passwordHash !== before?.passwordHash,
          await openSessions(),
          rows,
          locks.rowCount,
        ]);
      });
      await browser.post(VERIFY, { code, password: NEW_PASSWORD });

      expect(atSending).toEqual([[true, 1, [{ status: 'pending' }], 1]]);
      expect(world.sent.at(-1)).toMatchObject({
        to: SARA.email,
        subject: 'كلمة مرور جديدة لحسابك في Loopline',
      });
    });
  });

  it('may fail: the reset still succeeds, and the row says so', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await asked(world);
      world.breakMail(true);
      const res = await browser.post(VERIFY, { code, password: NEW_PASSWORD });
      expect(res.status).toBe(200);
      expect(await meStatus(browser)).toBe(200);
      const rows = await database.db.select().from(emails).orderBy(emails.createdAt, emails.id);
      expect(rows.at(-1)).toMatchObject({ template: 'password_changed', status: 'failed' });
    });
  });

  it('is not sent, or saved, after a wrong code', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await asked(world);
      const count = world.sent.length;
      await browser.post(VERIFY, { code: wrong(code), password: NEW_PASSWORD });
      expect(world.sent).toHaveLength(count);
      expect(await database.db.$count(emails)).toBe(count);
      expect((await new Browser(world.app).post(SIGN_IN, LOGIN)).status).toBe(200);
    });
  });
});

describe('VALIDATION and NOT_FOUND', () => {
  it.each([
    [RESET, { email: 'not-an-email', locale: 'en' }, 'email', 'invalid_format'],
    [RESET, { email: SARA.email, locale: 'fr' }, 'locale', 'invalid_value'],
    [VERIFY, { code: '12345', password: NEW_PASSWORD }, 'code', 'invalid_format'],
    [VERIFY, { code: '123456', password: 'short' }, 'password', 'too_small'],
    [VERIFY, { code: '123456', password: 'x'.repeat(129) }, 'password', 'too_big'],
    [VERIFY, { code: '123456', password: 'PassWord123' }, 'password', 'too_common'],
  ])('%s %j', async (path, body, field, rule) => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await asked(world);
      // More often than a code allows wrong tries, and the code still works.
      for (let n = 0; n < 6; n += 1) {
        expect(errorOf(await browser.post(path, body))).toEqual({
          status: 400,
          code: 'VALIDATION',
          fields: [{ path: field, rule }],
        });
      }
      expect((await browser.post(VERIFY, { code, password: NEW_PASSWORD })).status).toBe(200);
    });
  });

  it('NOT_FOUND: no attempt, or the token of a sign-up', async () => {
    await inWorld(async (world) => {
      const signUp = new Browser(world.app);
      await signUp.post('/api/auth/sign-up', SARA);
      signUp.cookies.set('loopline_password_reset', signUp.cookie('loopline_sign_up'));
      for (const browser of [new Browser(world.app), signUp]) {
        for (const res of [
          await browser.get(RESET),
          await browser.post(VERIFY, { code: '123456', password: NEW_PASSWORD }),
          await browser.post(RESEND),
        ]) {
          expect(errorOf(res)).toEqual({ status: 404, code: 'NOT_FOUND' });
        }
      }
    });
  });

  it('signing out removes the cookie of an unfinished reset', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      await asked(world, SARA.email, browser);
      await browser.post('/api/auth/sign-out');
      expect([...browser.cookies.keys()]).toEqual(['loopline_device']);
    });
  });
});

describe('at the same time', () => {
  const holdUser = {
    hold: (client: { query: (text: string) => Promise<unknown> }) =>
      client.query('select 1 from users for update'),
    waiting: '%from "users"%for update%',
  };

  const outcome = (result: PromiseSettledResult<unknown> | undefined): unknown => {
    if (result?.status === 'fulfilled') return 'ok';
    const reason: unknown = result?.reason;
    return reason instanceof AppError ? reason.code : reason;
  };

  /** Lets both calls wait for the user's row, `first` in front of `second`, and then lets go. */
  async function inOrder(first: () => Promise<unknown>, second: () => Promise<unknown>) {
    const holder = await database.pool.connect();
    const waitFor = (count: number) =>
      vi.waitFor(async () => {
        const { rows } = await database.pool.query(
          `select 1 from pg_stat_activity where datname = current_database()
             and wait_event_type = 'Lock' and query like $1`,
          [holdUser.waiting],
        );
        expect(rows).toHaveLength(count);
      }, 5_000);
    try {
      await holder.query('begin');
      await holdUser.hold(holder);
      const one = Promise.allSettled([first()]);
      await waitFor(1);
      const two = Promise.allSettled([second()]);
      await waitFor(2);
      await holder.query('commit');
      return [outcome((await one)[0]), outcome((await two)[0])];
    } finally {
      await holder.query('rollback');
      holder.release();
    }
  }

  // Everything that a person with the old password can be doing.
  const signIns = {
    'on a known device': async (world: World, known: Browser) => {
      const deviceTokens = [known.cookie('loopline_device')];
      return Promise.resolve(() => world.signInService.startSignIn({ ...LOGIN, deviceTokens }));
    },
    'on a new device': async (world: World) =>
      Promise.resolve(() => world.signInService.startSignIn({ ...LOGIN, deviceTokens: [] })),
    'with its emailed code': async (world: World) => {
      const browser = new Browser(world.app);
      await browser.post(SIGN_IN, LOGIN);
      const code = codeIn(world.sent.at(-1));
      const token = browser.cookie('loopline_sign_in');
      return () => world.signInService.confirmSignIn({ token, code });
    },
  };

  it.each([
    ['on a known device', 'first', ['ok', 'ok']],
    ['on a known device', 'second', ['ok', 'INVALID_CREDENTIALS']],
    ['on a new device', 'first', ['ok', 'ok']],
    ['on a new device', 'second', ['ok', 'INVALID_CREDENTIALS']],
    ['with its emailed code', 'first', ['ok', 'ok']],
    ['with its emailed code', 'second', ['ok', 'NOT_FOUND']],
  ] as const)(
    'a sign-in with the old password %s, that comes %s, leaves nothing open',
    async (kind, place, expected) => {
      await inWorld(async (world) => {
        const known = await signedUp(world);
        const signIn = await signIns[kind](world, known);
        const { browser, code } = await asked(world);
        const token = browser.cookie('loopline_password_reset');
        const tokens: string[] = [];
        const reset = async () => {
          const input = { token, code, password: NEW_PASSWORD };
          const done = await world.passwordResetService.confirmPasswordReset(input);
          tokens.push(hashToken(done.sessionToken), hashToken(done.deviceToken));
        };

        const results = await (place === 'first' ? inOrder(signIn, reset) : inOrder(reset, signIn));
        expect(results).toEqual(expected);

        // Only what the reset itself made.
        const open = await database.db.select().from(sessions).where(isNull(sessions.revokedAt));
        const devices = await database.db.select().from(trustedDevices);
        expect([...open, ...devices].map((row) => row.tokenHash)).toEqual(tokens);
        expect(await database.db.$count(signInAttempts)).toBe(0);
      });
    },
  );

  it('one code sent twice sets one password', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await asked(world);
      const token = browser.cookie('loopline_password_reset');
      const reset = (password: string) => () =>
        world.passwordResetService.confirmPasswordReset({ token, code, password });
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query('select 1 from password_reset_attempts for update'),
        waiting: '%from "password_reset_attempts"%for update%',
        calls: [reset(NEW_PASSWORD), reset(NEW_PASSWORD)],
      });
      expect(results.map(outcome).sort()).toEqual(['CODE_EXPIRED', 'ok']);
      expect(await openSessions()).toBe(1);
      expect(await database.db.$count(trustedDevices)).toBe(1);
    });
  });

  it('two resets do not block each other, and the last one wins', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const one = await asked(world);
      const two = await asked(world);
      const reset = ({ browser, code }: typeof one, password: string) => {
        const token = browser.cookie('loopline_password_reset');
        return () => world.passwordResetService.confirmPasswordReset({ token, code, password });
      };
      const last = 'the last of the two';
      expect(await inOrder(reset(one, NEW_PASSWORD), reset(two, last))).toEqual(['ok', 'ok']);

      expect(await openSessions()).toBe(1);
      expect(await database.db.$count(trustedDevices)).toBe(1);
      const signIn = (password: string) =>
        new Browser(world.app).post(SIGN_IN, { ...LOGIN, password });
      expect((await signIn(NEW_PASSWORD)).status).toBe(401);
      expect((await signIn(last)).status).toBe(200);
    });
  });
});

describe('limits', () => {
  it('requests per IP, apart from sign-ups, and with the same answer for every email', async () => {
    const limits = { passwordResetsPerIp: { max: 2, windowMs: HOUR } };
    await inWorld(
      async (world) => {
        await signedUp(world);
        const ask = (email: string) => new Browser(world.app).post(RESET, { email, locale: 'en' });
        for (const email of [SARA.email, NOBODY]) expect((await ask(email)).status).toBe(200);
        for (const email of [SARA.email, NOBODY]) {
          expect(errorOf(await ask(email))).toMatchObject({
            status: 429,
            code: 'TOO_MANY_ATTEMPTS',
          });
        }
        expect((await new Browser(world.app).post('/api/auth/sign-up', OMAR)).status).toBe(200);
      },
      { limits },
    );
  });

  it('resends and failed codes per IP are shared with sign-up', async () => {
    const one = { max: 1, windowMs: HOUR };
    await inWorld(
      async (world) => {
        const signUp = new Browser(world.app);
        await signUp.post('/api/auth/sign-up', SARA);
        const code = codeIn(world.sent.at(-1));
        await signUp.post('/api/auth/sign-up/verify', { code: wrong(code) });
        await signUp.post('/api/auth/sign-up/resend');

        const reset = new Browser(world.app);
        await reset.post(RESET, { email: NOBODY, locale: 'en' });
        const body = { code: '123456', password: NEW_PASSWORD };
        for (const res of [await reset.post(VERIFY, body), await reset.post(RESEND)]) {
          expect(errorOf(res)).toMatchObject({ status: 429, code: 'TOO_MANY_ATTEMPTS' });
        }
      },
      { limits: { resendsPerIp: one, failedCodeChecksPerIp: one } },
    );
  });

  it('emails per address are counted apart from sign-up and new-device emails', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const ask = (path: string, body: object) => new Browser(world.app).post(path, body);
      const reset = { email: SARA.email, locale: 'en' };
      for (let n = 0; n < 5; n += 1) expect((await ask(RESET, reset)).status).toBe(200);
      expect((await ask(RESET, reset)).status).toBe(429);
      expect((await ask('/api/auth/sign-up', SARA)).status).toBe(200);
      expect((await ask(SIGN_IN, LOGIN)).status).toBe(200);
      // The refused request saved nothing.
      expect(await database.db.$count(passwordResetAttempts)).toBe(5);
    });
  });
});

describe('what is stored', () => {
  it('deletes requests that ended more than a day ago, with their codes and emails', async () => {
    await inWorld(async (world) => {
      const ask = (email: string) => new Browser(world.app).post(RESET, { email, locale: 'en' });
      await ask('old@example.com');
      world.advance(MINUTE);
      await ask('younger@example.com');
      world.advance(DAY + HOUR);
      await ask(NOBODY);

      const attempts = await database.db.select().from(passwordResetAttempts);
      expect(attempts.map(({ email }) => email).sort()).toEqual([NOBODY, 'younger@example.com']);
      expect(await database.db.$count(verificationCodes)).toBe(2);
      expect(await database.db.$count(emails)).toBe(2);
    });
  });

  it('holds only hashes, and no secret reaches the log or an answer', async () => {
    await inWorld(async (world) => {
      await signedUp(world);
      const { browser, code } = await asked(world);
      const attempt = browser.cookie('loopline_password_reset');
      const body = { code, password: NEW_PASSWORD };
      const answers = [
        await browser.post(VERIFY, { ...body, code: wrong(code) }),
        await browser.post(VERIFY, body),
      ];
      const tables = [
        'password_reset_attempts',
        'verification_codes',
        'sessions',
        'trusted_devices',
        'emails',
        'users',
      ];
      const rows: string[] = [];
      for (const table of tables) {
        const { rows: found } = await database.pool.query(`select t::text as row from ${table} t`);
        rows.push(JSON.stringify(found));
      }
      const stored = rows.join('\n');
      expect(stored).toContain(hashToken(attempt));

      const tokens = [
        attempt,
        browser.cookie('loopline_session'),
        browser.cookie('loopline_device'),
      ];
      const bodies = answers.map((res) => res.text).join('\n');
      expect(world.log()).toContain(VERIFY);
      for (const secret of [...tokens, NEW_PASSWORD]) expect(stored).not.toContain(secret);
      for (const secret of [...tokens, ...tokens.map(hashToken), code, NEW_PASSWORD, 'argon2']) {
        expect(world.log()).not.toContain(secret);
        expect(bodies).not.toContain(secret);
      }
      expect(world.log()).not.toContain(SARA.email);
    });
  });
});
