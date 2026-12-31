import { userResponseSchema } from '@loopline/shared';
import { hash, verify } from '@node-rs/argon2';
import { eq, isNull } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../db/client.ts';
import { emails, sessions, signInAttempts, trustedDevices, users } from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { AppError } from '../../errors.ts';
import { Browser, errorOf, setCookies } from './auth-test-browser.ts';
import { codeIn, inAuthWorld, OTHER, SARA, type World } from './auth-test-world.ts';
import { REPLACED_SESSION_VALID_MS } from './session-service.ts';
import { hashToken } from './token-crypto.ts';

// The real functions, but the tests can count the calls.
vi.mock('@node-rs/argon2', { spy: true });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const CHANGE = '/api/auth/password';
const SIGN_IN = '/api/auth/sign-in';
const RESET = '/api/auth/password-reset';
const ME = '/api/auth/me';

const NEW_PASSWORD = 'a river behind the hill';
const OMAR = { ...OTHER, name: 'Omar', email: 'omar@example.com' };
const LOGIN = { email: SARA.email, password: SARA.password };
const RIGHT = { currentPassword: SARA.password, password: NEW_PASSWORD };
const WRONG = { currentPassword: 'not her password', password: NEW_PASSWORD };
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

/** Signs in on a new browser, with its emailed code. */
async function signedIn(world: World) {
  const browser = new Browser(world.app);
  await browser.post(SIGN_IN, LOGIN);
  const res = await browser.post(`${SIGN_IN}/verify`, { code: codeIn(world.sent.at(-1)) });
  expect(res.status).toBe(200);
  return browser;
}

const meStatus = async (browser: Browser) => (await browser.get(ME)).status;
const passwordHashOf = async (email: string) => {
  const [user] = await database.db.select().from(users).where(eq(users.email, email));
  return user?.passwordHash;
};

const outcome = (result: PromiseSettledResult<unknown> | undefined): unknown => {
  if (result?.status === 'fulfilled') return 'ok';
  const reason: unknown = result?.reason;
  return reason instanceof AppError ? reason.code : reason;
};

describe('the correct current password', () => {
  it('saves the new one, and answers with the user', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const res = await browser.post(CHANGE, RIGHT);
      expect(res.status).toBe(200);
      expect(userResponseSchema.parse(res.body)).toEqual((await browser.get(ME)).body);

      expect(errorOf(await browser.post(SIGN_IN, LOGIN))).toEqual(INVALID);
      const again = await browser.post(SIGN_IN, { ...LOGIN, password: NEW_PASSWORD });
      // Known again, so without a code.
      expect(again.body).toMatchObject({ status: 'signed_in' });
    });
  });

  it('closes everything else of this user, and touches nobody else', async () => {
    await inWorld(async (world) => {
      const omar = await signedUp(world, OMAR);
      const here = await signedUp(world);
      const there = await signedIn(world);
      // Somebody with the old password who still needs the code.
      const waiting = new Browser(world.app);
      await waiting.post(SIGN_IN, LOGIN);
      const waitingCode = codeIn(world.sent.at(-1));
      await omar.post(SIGN_IN, { email: OMAR.email, password: 'wrong' });
      const omarHash = await passwordHashOf(OMAR.email);
      const omarDevice = omar.cookie('loopline_device');

      expect((await here.post(CHANGE, RIGHT)).status).toBe(200);

      expect([await meStatus(here), await meStatus(there), await meStatus(omar)]).toEqual([
        200, 401, 200,
      ]);
      expect(errorOf(await waiting.post(`${SIGN_IN}/verify`, { code: waitingCode }))).toEqual({
        status: 404,
        code: 'NOT_FOUND',
      });
      expect(await database.db.$count(signInAttempts)).toBe(0);
      // The other browser is a new device again.
      const back = await there.post(SIGN_IN, { ...LOGIN, password: NEW_PASSWORD });
      expect(back.body).toMatchObject({ status: 'code_required' });

      const devices = await database.db.select().from(trustedDevices);
      const known = [omarDevice, here.cookie('loopline_device').split('.')[0] ?? ''];
      expect(devices.map((row) => row.tokenHash).sort()).toEqual(known.map(hashToken).sort());
      expect(await passwordHashOf(OMAR.email)).toBe(omarHash);
    });
  });

  it('makes the codes of open resets useless, but not their pages', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const reset = new Browser(world.app);
      await reset.post(RESET, { email: 'SARA@example.com', locale: 'en' });
      const code = codeIn(world.sent.at(-1));
      await browser.post(CHANGE, RIGHT);

      expect((await reset.get(RESET)).status).toBe(200);
      const res = await reset.post(`${RESET}/verify`, { code, password: 'one more password' });
      expect(errorOf(res)).toEqual({ status: 400, code: 'CODE_INVALID' });
    });
  });

  it('works for a password typed on another keyboard', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world, { ...SARA, password: 'caf\u00e9 by the sea' });
      const body = { currentPassword: 'cafe\u0301 by the sea', password: NEW_PASSWORD };
      expect((await browser.post(CHANGE, body)).status).toBe(200);
    });
  });
});

describe('this browser', () => {
  it('gets a new session token, and the old one ends after a minute', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const oldToken = browser.cookie('loopline_session');
      // Another tab that sent its request before the answer came back.
      const lateTab = new Browser(world.app);
      lateTab.cookies.set('loopline_session', oldToken);

      const res = await browser.post(CHANGE, RIGHT);
      const names = setCookies(res).map(({ name }) => name);
      expect(names.sort()).toEqual(['loopline_device', 'loopline_session']);
      expect(browser.cookie('loopline_session')).not.toBe(oldToken);

      expect(await meStatus(lateTab)).toBe(200);
      world.advance(REPLACED_SESSION_VALID_MS - 1);
      expect(await meStatus(lateTab)).toBe(200);
      world.advance(1);
      expect(await meStatus(lateTab)).toBe(401);
      expect(await meStatus(browser)).toBe(200);
    });
  });

  it('already works with the new session while the email is on its way', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const tab = new Browser(world.app);
      tab.cookies.set('loopline_session', browser.cookie('loopline_session'));
      const during: number[] = [];
      world.beforeSend(async () => {
        during.push(await meStatus(tab));
      });
      expect((await browser.post(CHANGE, RIGHT)).status).toBe(200);
      expect(during).toEqual([200]);
    });
  });

  it('never makes an old session longer', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const old = new Browser(world.app);
      old.cookies.set('loopline_session', browser.cookie('loopline_session'));
      world.advance(30 * 24 * HOUR - 10_000);
      expect((await browser.post(CHANGE, RIGHT)).status).toBe(200);
      world.advance(10_000);
      expect(await meStatus(old)).toBe(401);
      expect(await meStatus(browser)).toBe(200);
    });
  });

  it('a second request with the old token does not sign out, and changes nothing', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const second = new Browser(world.app);
      second.cookies.set('loopline_session', browser.cookie('loopline_session'));
      await browser.post(CHANGE, RIGHT);
      const saved = await passwordHashOf(SARA.email);

      const res = await second.post(CHANGE, RIGHT);
      expect(errorOf(res)).toEqual(INVALID);
      expect(setCookies(res)).toEqual([]);
      expect(await passwordHashOf(SARA.email)).toBe(saved);
      expect([await meStatus(browser), await meStatus(second)]).toEqual([200, 200]);
      expect(await database.db.$count(emails, eq(emails.template, 'password_changed'))).toBe(1);
    });
  });
});

describe('errors', () => {
  it.each([
    [{ password: NEW_PASSWORD }, 'currentPassword', 'invalid_type'],
    [{ ...RIGHT, currentPassword: '' }, 'currentPassword', 'too_small'],
    [{ ...WRONG, password: 'short' }, 'password', 'too_small'],
    [{ ...WRONG, password: 'x'.repeat(129) }, 'password', 'too_big'],
    [{ ...WRONG, password: 'PassWord123' }, 'password', 'too_common'],
    [{ currentPassword: 'the same one', password: 'the same one' }, 'password', 'same_as_current'],
    [{ ...RIGHT, password: SARA.password }, 'password', 'same_as_current'],
  ])('VALIDATION: %j', async (body, path, rule) => {
    await inWorld(
      async (world) => {
        const browser = await signedUp(world);
        const count = world.sent.length;
        vi.clearAllMocks();
        // More often than the limit, and it is not used up.
        for (let n = 0; n < 2; n += 1) {
          const error = { status: 400, code: 'VALIDATION', fields: [{ path, rule }] };
          expect(errorOf(await browser.post(CHANGE, body))).toEqual(error);
        }
        expect(vi.mocked(verify)).not.toHaveBeenCalled();
        expect(world.sent).toHaveLength(count);
        expect((await browser.post(CHANGE, RIGHT)).status).toBe(200);
      },
      { limits: { wrongCurrentPasswordsPerUser: { max: 1, windowMs: HOUR } } },
    );
  });

  it('INVALID_CREDENTIALS: nothing changes, and the user stays signed in', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const there = await signedIn(world);
      const count = world.sent.length;
      const before = await passwordHashOf(SARA.email);
      vi.clearAllMocks();
      const res = await browser.post(CHANGE, WRONG);
      expect(errorOf(res)).toEqual(INVALID);
      expect(setCookies(res)).toEqual([]);
      expect(vi.mocked(hash)).not.toHaveBeenCalled();
      expect(await passwordHashOf(SARA.email)).toBe(before);
      expect(world.sent).toHaveLength(count);
      expect([await meStatus(browser), await meStatus(there)]).toEqual([200, 200]);
    });
  });

  it('INVALID_CREDENTIALS: an account without a password', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      await database.db.update(users).set({ passwordHash: null });
      expect(errorOf(await browser.post(CHANGE, RIGHT))).toEqual(INVALID);
      expect(await passwordHashOf(SARA.email)).toBeNull();
    });
  });

  it('UNAUTHENTICATED without a session, and USER_CHANGED for the form of somebody else', async () => {
    await inWorld(async (world) => {
      const res = await new Browser(world.app).post(CHANGE, RIGHT);
      expect(errorOf(res)).toEqual({ status: 401, code: 'UNAUTHENTICATED' });

      const browser = await signedUp(world);
      const other = await request(world.app)
        .post(CHANGE)
        .set('Cookie', `loopline_session=${browser.cookie('loopline_session')}`)
        .set('X-User-Id', '01a2c3cb-f5a2-798a-93b0-b48ae2ee0deb')
        .send(RIGHT);
      expect(errorOf(other)).toEqual({ status: 409, code: 'USER_CHANGED' });
      expect((await browser.post(CHANGE, RIGHT)).status).toBe(200);
    });
  });
});

describe('TOO_MANY_ATTEMPTS', () => {
  it('per user: 10 wrong ones in an hour, then not even the correct one', async () => {
    await inWorld(async (world) => {
      const here = await signedUp(world);
      const there = await signedIn(world);
      const omar = await signedUp(world, OMAR);
      // Correct ones never count, and neither does another session start again at zero.
      for (let n = 0; n < 10; n += 1) {
        expect(errorOf(await (n % 2 === 0 ? here : there).post(CHANGE, WRONG))).toEqual(INVALID);
      }
      vi.clearAllMocks();
      const blocked = { status: 429, code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 3_600 };
      for (const browser of [here, there]) {
        expect(errorOf(await browser.post(CHANGE, RIGHT))).toEqual(blocked);
      }
      expect(vi.mocked(verify)).not.toHaveBeenCalled();
      expect(await meStatus(here)).toBe(200);

      // Neither somebody else nor signing in is blocked.
      const change = { currentPassword: OMAR.password, password: NEW_PASSWORD };
      expect((await omar.post(CHANGE, change)).status).toBe(200);
      expect((await here.post(SIGN_IN, LOGIN)).status).toBe(200);

      world.advance(HOUR);
      expect((await here.post(CHANGE, RIGHT)).status).toBe(200);
    });
  });

  it('per user: tries at the same moment cannot pass it together', async () => {
    await inWorld(
      async (world) => {
        const browser = await signedUp(world);
        const tries = Array.from({ length: 5 }, () => browser.post(CHANGE, WRONG));
        const statuses = (await Promise.all(tries)).map((res) => res.status);
        expect(statuses.sort()).toEqual([401, 401, 429, 429, 429]);
      },
      { limits: { wrongCurrentPasswordsPerUser: { max: 2, windowMs: HOUR } } },
    );
  });

  it('per IP: shared with signing in, in both directions', async () => {
    await inWorld(
      async (world) => {
        const browser = await signedUp(world);
        await browser.post(CHANGE, WRONG);
        await browser.post(SIGN_IN, { ...LOGIN, password: 'wrong' });
        for (const res of [
          await browser.post(CHANGE, RIGHT),
          await new Browser(world.app).post(SIGN_IN, LOGIN),
        ]) {
          expect(errorOf(res)).toMatchObject({ status: 429, code: 'TOO_MANY_ATTEMPTS' });
        }
      },
      { limits: { wrongPasswordsPerIp: { max: 2, windowMs: HOUR } } },
    );
  });

  it('an attack on the sign-in page does not stop the owner', async () => {
    await inWorld(
      async (world) => {
        const browser = await signedUp(world);
        const stranger = new Browser(world.app);
        await stranger.post(SIGN_IN, { ...LOGIN, password: 'wrong' });
        expect((await stranger.post(SIGN_IN, LOGIN)).status).toBe(429);
        expect((await browser.post(CHANGE, RIGHT)).status).toBe(200);
      },
      { limits: { wrongPasswordsPerEmail: { max: 1, windowMs: HOUR } } },
    );
  });
});

describe('at the same time', () => {
  const change = (world: World, browser: Browser, userId: string, password = NEW_PASSWORD) => {
    const sessionToken = browser.cookie('loopline_session');
    return () =>
      world.passwordChangeService.changePassword({ ...RIGHT, password, userId, sessionToken });
  };
  const idOf = async (browser: Browser) =>
    userResponseSchema.parse((await browser.get(ME)).body).user.id;

  /** Both have checked the old password, and wait for the user's row. */
  const together = async (calls: (() => Promise<unknown>)[]) =>
    (
      await meetAtLock(database.pool, {
        hold: (client) => client.query('select 1 from users for update'),
        waiting: '%from "users"%for update%',
        calls,
      })
    ).map(outcome);

  it('one of two changes wins, and the other saves nothing', async () => {
    await inWorld(async (world) => {
      const here = await signedUp(world);
      const there = await signedIn(world);
      const id = await idOf(here);
      const calls = [change(world, here, id), change(world, there, id, 'another new password')];
      expect((await together(calls)).sort()).toEqual(['INVALID_CREDENTIALS', 'ok']);
      // The new session of the winner, and its replaced one.
      expect(await database.db.$count(sessions, isNull(sessions.revokedAt))).toBe(2);
      expect(await database.db.$count(trustedDevices)).toBe(1);
      world.advance(MINUTE);
      expect([await meStatus(here), await meStatus(there)]).toEqual([401, 401]);
    });
  });

  it('a sign-in with the old password leaves nothing open', async () => {
    await inWorld(async (world) => {
      const here = await signedUp(world);
      const deviceTokens = [here.cookie('loopline_device')];
      const signIn = () => world.signInService.startSignIn({ ...LOGIN, deviceTokens });
      const [changed, other] = await together([change(world, here, await idOf(here)), signIn]);
      expect(changed).toBe('ok');
      // First and closed after it, or second and refused.
      expect(['ok', 'INVALID_CREDENTIALS']).toContain(other);
      expect(await database.db.$count(sessions, isNull(sessions.revokedAt))).toBe(2);
      expect(await database.db.$count(trustedDevices)).toBe(1);
      expect(await database.db.$count(signInAttempts)).toBe(0);
    });
  });

  it('a reset that ends first wins', async () => {
    await inWorld(async (world) => {
      const thief = await signedUp(world);
      const id = await idOf(thief);
      const owner = new Browser(world.app);
      await owner.post(RESET, { email: SARA.email, locale: 'en' });
      const code = codeIn(world.sent.at(-1));
      // The change has checked the old password, and is hashing the new one.
      const stolen = change(world, thief, id, 'chosen by the thief');
      vi.mocked(hash).mockImplementationOnce(async () => {
        const res = await owner.post(`${RESET}/verify`, { code, password: NEW_PASSWORD });
        expect(res.status).toBe(200);
        return 'never saved';
      });
      expect(outcome((await Promise.allSettled([stolen()]))[0])).toBe('INVALID_CREDENTIALS');
      expect([await meStatus(owner), await meStatus(thief)]).toEqual([200, 401]);
    });
  });

  it('a sign-out in another tab is not undone', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const id = await idOf(browser);
      const before = await passwordHashOf(SARA.email);
      const call = change(world, browser, id);
      vi.mocked(hash).mockImplementationOnce(async () => {
        await browser.post('/api/auth/sign-out');
        return 'never saved';
      });
      expect(outcome((await Promise.allSettled([call()]))[0])).toBe('UNAUTHENTICATED');
      expect(await passwordHashOf(SARA.email)).toBe(before);
      expect(await database.db.$count(sessions, isNull(sessions.revokedAt))).toBe(0);
    });
  });
});

describe('the "password changed" email', () => {
  it('goes to the owner after everything is saved, without the password', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      const before = await passwordHashOf(SARA.email);
      world.beforeSend(async () => {
        expect(await passwordHashOf(SARA.email)).not.toBe(before);
      });
      expect((await browser.post(CHANGE, RIGHT)).status).toBe(200);
      const email = world.sent.at(-1);
      expect(email).toMatchObject({
        to: SARA.email,
        subject: 'A new password for your Loopline account',
      });
      expect(JSON.stringify(email)).not.toContain(NEW_PASSWORD);
    });
  });

  it('may fail: the new password still works', async () => {
    await inWorld(async (world) => {
      const browser = await signedUp(world);
      world.breakMail(true);
      expect((await browser.post(CHANGE, RIGHT)).status).toBe(200);
      expect(await meStatus(browser)).toBe(200);
      const rows = await database.db.select().from(emails).orderBy(emails.createdAt, emails.id);
      expect(rows.at(-1)).toMatchObject({ template: 'password_changed', status: 'failed' });
    });
  });
});

it('no password or token reaches the log, the answers or the database', async () => {
  await inWorld(async (world) => {
    const browser = await signedUp(world);
    const oldToken = browser.cookie('loopline_session');
    const answers = [
      await browser.post(CHANGE, WRONG),
      await browser.post(CHANGE, { ...RIGHT, password: SARA.password }),
      await browser.post(CHANGE, RIGHT),
    ];
    const seen = answers.map((res) => res.text).join('\n');
    const rows = await database.pool.query(
      'select u::text, (select json_agg(s) from sessions s)::text as s from users u',
    );
    const stored = JSON.stringify(rows.rows);
    expect(world.log()).toContain(CHANGE);
    const passwords = [SARA.password, NEW_PASSWORD, WRONG.currentPassword];
    const tokens = [oldToken, browser.cookie('loopline_session')];
    for (const secret of [...passwords, ...tokens]) {
      expect(world.log()).not.toContain(secret);
      expect(seen).not.toContain(secret);
      expect(stored).not.toContain(secret);
    }
    expect(world.log()).not.toContain('argon2');
  });
});
