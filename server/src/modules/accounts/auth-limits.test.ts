import { errorResponseSchema } from '@loopline/shared';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../db/client.ts';
import { emails, sessions, signInAttempts, signUpAttempts, users } from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { AppError } from '../../errors.ts';
import { LIMITS } from './limits.ts';
import { codeIn, inAuthWorld, SARA, wrong, type World } from './auth-test-world.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const SIGN_UP = '/api/auth/sign-up';
const VERIFY = '/api/auth/sign-up/verify';
const RESEND = '/api/auth/sign-up/resend';
const SIGN_IN = '/api/auth/sign-in';

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

afterEach(() => {
  vi.useRealTimers();
});

const inWorld = (
  run: (world: World) => Promise<void>,
  options?: Parameters<typeof inAuthWorld>[2],
) => inAuthWorld(database, run, options);

type Headers = Record<string, string>;

function signUp(app: Express, email: string, headers: Headers = {}) {
  return request(app)
    .post(SIGN_UP)
    .set(headers)
    .send({ ...SARA, email });
}

function post(app: Express, path: string, cookie: string, body: object = {}) {
  return request(app).post(path).set('Cookie', cookie).send(body);
}

function cookieFrom(res: Response): string {
  const [cookie] = (res.headers['set-cookie'] ?? []) as string[];
  if (cookie === undefined) throw new Error('the answer sets no cookie');
  return cookie.slice(0, cookie.indexOf(';'));
}

/** Checks the whole answer, so nothing in it can say which limit was reached. */
function expectBlocked(res: Response, retryAfterSeconds: number): void {
  expect(res.status).toBe(429);
  const requestId = res.headers['x-request-id'] as string;
  expect(res.body).toEqual({ error: { code: 'TOO_MANY_ATTEMPTS', requestId, retryAfterSeconds } });
  expect(errorResponseSchema.parse(res.body)).toEqual(res.body);
  expect(Object.keys(res.headers).join()).not.toMatch(/limit|retry|set-cookie/i);
}

/** Stops the clock of the IP counters, which is not the clock of the services. */
function stopIpClock(): (ms: number) => void {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2030-01-01T00:00:00.000Z') });
  return (ms) => vi.setSystemTime(Date.now() + ms);
}

it('has the numbers of decisions 141, 144, 153 and 154', () => {
  expect(LIMITS).toEqual({
    wrongTriesPerCode: 5,
    codeEmailsPerAddress: [
      { max: 5, windowMs: HOUR },
      { max: 10, windowMs: 24 * HOUR },
    ],
    signUpsPerIp: { max: 20, windowMs: HOUR },
    passwordResetsPerIp: { max: 20, windowMs: HOUR },
    resendsPerIp: { max: 20, windowMs: HOUR },
    failedCodeChecksPerIp: { max: 30, windowMs: HOUR },
    wrongPasswordsPerIp: { max: 20, windowMs: HOUR },
    wrongPasswordsPerEmail: { max: 30, windowMs: 15 * MINUTE },
    wrongPasswordsPerKnownDevice: { max: 30, windowMs: 15 * MINUTE },
    wrongCurrentPasswordsPerUser: { max: 10, windowMs: HOUR },
  });
});

describe('sign-up emails per address', () => {
  // The five emails of the first hour, one minute apart, in different letter cases.
  const CASES = ['sara@example.com', 'SARA@example.com', 'Sara@Example.com', 'sara@EXAMPLE.com'];

  it.each([false, true])(
    '5 per hour, sign-ups and resends together (registered: %s)',
    async (registered) => {
      await inWorld(async ({ app, sent, advance }) => {
        if (registered) {
          await database.db
            .insert(users)
            .values({ email: 'sARA@example.com', name: 'Sara', locale: 'en' });
        }
        let cookie = '';
        for (const email of CASES) {
          const res = await signUp(app, email);
          expect(res.status).toBe(200);
          cookie = cookieFrom(res);
          advance(MINUTE);
        }
        expect((await post(app, RESEND, cookie)).status).toBe(200);
        advance(MINUTE);
        expect(sent).toHaveLength(5);

        // 5 minutes after the first email, which leaves the window after 60.
        expectBlocked(await signUp(app, SARA.email), 55 * 60);
        expectBlocked(await post(app, RESEND, cookie), 55 * 60);
        expect(sent).toHaveLength(5);
        expect(await database.db.$count(signUpAttempts)).toBe(4);
        expect((await signUp(app, 'omar@example.com')).status).toBe(200);

        advance(55 * MINUTE - 1);
        expectBlocked(await signUp(app, SARA.email), 1);
        advance(1);
        expect((await signUp(app, SARA.email)).status).toBe(200);
        // Only one place became free: the second email was made a minute after the first.
        expectBlocked(await signUp(app, SARA.email), 60);
      });
    },
  );

  it('10 per day', async () => {
    await inWorld(async ({ app, advance }) => {
      for (let n = 0; n < 10; n += 1) {
        if (n === 5) advance(HOUR);
        expect((await signUp(app, SARA.email)).status).toBe(200);
      }
      // The hour asks for 60 minutes and the day for 23 hours: the longer one is the true answer.
      expectBlocked(await signUp(app, SARA.email), 23 * 60 * 60);
      advance(23 * HOUR - 1);
      expectBlocked(await signUp(app, SARA.email), 1);
      advance(1);
      expect((await signUp(app, SARA.email)).status).toBe(200);
    });
  });

  it('does not count failed emails', async () => {
    await inWorld(async ({ app, breakMail }) => {
      breakMail(true);
      const failed = await signUp(app, SARA.email);
      const cookie = cookieFrom(failed);
      for (let n = 0; n < 6; n += 1) expect((await post(app, RESEND, cookie)).status).toBe(503);
      breakMail(false);
      expect((await post(app, RESEND, cookie)).status).toBe(200);
    });
  });

  it('still holds after a restart, which clears only the counters per IP', async () => {
    await inWorld(
      async ({ app, restart }) => {
        for (let n = 0; n < 5; n += 1) expect((await signUp(app, SARA.email)).status).toBe(200);
        expect((await signUp(app, 'omar@example.com')).status).toBe(429);

        const restarted = restart();
        expect((await signUp(restarted, 'omar@example.com')).status).toBe(200);
        expectBlocked(await signUp(restarted, SARA.email), 60 * 60);
      },
      { limits: { signUpsPerIp: { max: 5, windowMs: HOUR } } },
    );
  });

  it.each([false, true])(
    'sign-ups at the same time share the last place (registered: %s)',
    async (registered) => {
      await inWorld(async ({ service, signUp: start, sent }) => {
        if (registered) {
          await database.db.insert(users).values({ email: SARA.email, name: 'Sara', locale: 'en' });
        }
        for (let n = 0; n < 4; n += 1) await (await service.startSignUp(SARA)).send();

        const results = await meetAtLock(database.pool, {
          hold: (client) =>
            client.query(
              `select pg_advisory_xact_lock(hashtextextended(lower('sara@example.com'), 0))`,
            ),
          waiting: 'select pg_advisory_xact_lock(%',
          calls: CASES.map((email) => () => service.startSignUp({ ...SARA, email })),
        });

        const codes = results.map((result) => {
          if (result.status === 'fulfilled') return 'ok';
          const reason: unknown = result.reason;
          return reason instanceof AppError ? reason.code : reason;
        });
        expect(codes.sort()).toEqual([...Array<string>(3).fill('TOO_MANY_ATTEMPTS'), 'ok']);
        expect(await database.db.$count(emails)).toBe(5);

        // Another address does not wait for this one.
        await start({ ...SARA, email: 'omar@example.com' });
        expect(sent).toHaveLength(5);
      });
    },
  );
});

describe('limits per IP', () => {
  it('20 sign-ups per hour, whatever the address', async () => {
    const advanceIpClock = stopIpClock();
    await inWorld(async ({ app }) => {
      for (let n = 0; n < 20; n += 1) {
        expect((await signUp(app, `person${String(n)}@example.com`)).status).toBe(200);
      }
      expectBlocked(await signUp(app, 'one-more@example.com'), 60 * 60);
      advanceIpClock(HOUR - 1);
      expectBlocked(await signUp(app, 'one-more@example.com'), 1);
      advanceIpClock(1);
      expect((await signUp(app, 'one-more@example.com')).status).toBe(200);
    });
  });

  it('20 resends per hour', async () => {
    stopIpClock();
    await inWorld(async ({ app }) => {
      const cookie = cookieFrom(await signUp(app, SARA.email));
      for (let n = 0; n < 20; n += 1) {
        expect((await post(app, RESEND, cookie)).body).toMatchObject({
          error: { code: 'RESEND_TOO_SOON' },
        });
      }
      expectBlocked(await post(app, RESEND, cookie), 60 * 60);
    });
  });

  it('30 failed code checks per hour; correct codes and other errors do not count', async () => {
    const advanceIpClock = stopIpClock();
    await inWorld(async ({ app, sent }) => {
      const start = async (email: string) => {
        const cookie = cookieFrom(await signUp(app, email));
        return { cookie, code: codeIn(sent.at(-1)) };
      };
      const sara = await start(SARA.email);
      const guess = () => post(app, VERIFY, sara.cookie, { code: wrong(sara.code) });
      // CODE_INVALID four times, then CODE_EXPIRED: both are failed checks.
      for (let n = 0; n < 29; n += 1) expect((await guess()).status).toBe(400);

      for (let n = 0; n < 3; n += 1) {
        const other = await start(`person${String(n)}@example.com`);
        expect((await post(app, VERIFY, other.cookie, { code: other.code })).status).toBe(200);
        expect((await post(app, VERIFY, other.cookie, { code: 'abc' })).status).toBe(400);
        expect((await post(app, VERIFY, '', { code: '123456' })).status).toBe(404);
      }

      const last = await start('last@example.com');
      expect((await guess()).status).toBe(400);
      expectBlocked(await guess(), 60 * 60);
      expectBlocked(await post(app, VERIFY, last.cookie, { code: last.code }), 60 * 60);
      advanceIpClock(HOUR);
      expect((await post(app, VERIFY, last.cookie, { code: last.code })).status).toBe(200);
    });
  });

  it('requests at the same time cannot pass a limit together', async () => {
    await inWorld(
      async ({ app, sent }) => {
        const people = ['a', 'b', 'c', 'd', 'e'].map((name) => `${name}@example.com`);
        const started = await Promise.all(people.map((email) => signUp(app, email)));
        expect(started.map((res) => res.status).sort()).toEqual([200, 200, 429, 429, 429]);

        const ok = started.find((res) => res.status === 200);
        const cookie = ok === undefined ? '' : cookieFrom(ok);
        const code = '000000';
        expect(sent.map(codeIn)).not.toContain(code);
        const guesses = await Promise.all(people.map(() => post(app, VERIFY, cookie, { code })));
        expect(guesses.map((res) => res.status).sort()).toEqual([400, 400, 429, 429, 429]);
      },
      {
        limits: {
          signUpsPerIp: { max: 2, windowMs: HOUR },
          failedCodeChecksPerIp: { max: 2, windowMs: HOUR },
        },
      },
    );
  });

  it('a request that another site forged does not count', async () => {
    await inWorld(
      async ({ app }) => {
        const forged = { 'Sec-Fetch-Site': 'cross-site' };
        for (let n = 0; n < 3; n += 1) {
          expect((await signUp(app, SARA.email, forged)).status).toBe(403);
        }
        expect((await signUp(app, SARA.email)).status).toBe(200);
      },
      { limits: { signUpsPerIp: { max: 1, windowMs: HOUR } } },
    );
  });
});

describe('wrong passwords', () => {
  const WRONG = 'not the password';
  // Every request can come from another address, so the limit per IP stays out of the way.
  const manyIps = { trustProxyHops: 1 };
  let lastIp = 0;
  const newIp = () => {
    lastIp += 1;
    return `10.0.${String(Math.floor(lastIp / 250))}.${String((lastIp % 250) + 1)}`;
  };

  function signIn(
    app: Express,
    password: string,
    { email = SARA.email, ip = newIp(), cookie = '' } = {},
  ) {
    return request(app)
      .post(SIGN_IN)
      .set({ 'X-Forwarded-For': ip, Cookie: cookie })
      .send({ email, password });
  }

  /** Creates Sara's account and returns the cookies of the browser that it knows. */
  async function knownBrowser({ app, sent }: World): Promise<string> {
    const cookie = cookieFrom(await signUp(app, SARA.email));
    const res = await post(app, VERIFY, cookie, { code: codeIn(sent.at(-1)) });
    expect(res.status).toBe(200);
    const lines = res.headers['set-cookie'] as unknown as string[];
    return lines.map((line) => line.slice(0, line.indexOf(';'))).join('; ');
  }

  const statusesOf = (all: Response[]) => all.map((res) => res.status).sort();

  it('20 per hour from one IP, whatever the email; correct ones do not count', async () => {
    const advanceIpClock = stopIpClock();
    await inWorld(async (world) => {
      const { app } = world;
      const cookie = await knownBrowser(world);
      const ip = newIp();
      for (let n = 0; n < 20; n += 1) {
        const email = n % 2 === 0 ? SARA.email : `person${String(n)}@example.com`;
        expect((await signIn(app, SARA.password, { ip, cookie })).status).toBe(200);
        expect((await signIn(app, '', { ip })).status).toBe(400);
        expect((await signIn(app, WRONG, { email, ip })).status).toBe(401);
      }
      // Everybody at this address, with the correct password and on a known device too.
      for (const email of [SARA.email, 'nobody@example.com']) {
        expectBlocked(await signIn(app, WRONG, { email, ip }), 60 * 60);
      }
      expectBlocked(await signIn(app, SARA.password, { ip, cookie }), 60 * 60);
      expect((await signIn(app, SARA.password, { cookie })).status).toBe(200);

      advanceIpClock(HOUR);
      expect((await signIn(app, SARA.password, { ip, cookie })).status).toBe(200);
    }, manyIps);
  });

  it('30 in 15 minutes for one email, the same with and without an account', async () => {
    const answers: unknown[][] = [];
    for (const registered of [true, false]) {
      await inWorld(async (world) => {
        const { app, advance } = world;
        if (registered) await knownBrowser(world);
        const seen: unknown[] = [];
        for (let n = 0; n < 33; n += 1) {
          const email = n % 2 === 0 ? SARA.email : 'SARA@Example.com';
          const res = await signIn(app, WRONG, { email });
          const { requestId, ...error } = (res.body as { error: Record<string, unknown> }).error;
          expect(requestId).toBe(res.headers['x-request-id']);
          seen.push([res.status, error, Object.keys(res.headers).sort()]);
          advance(1_000);
        }
        answers.push(seen);

        // Even the correct password: otherwise guessing could simply go on.
        expectBlocked(await signIn(app, SARA.password), 15 * 60 - 33);
        expect((await signIn(app, WRONG, { email: 'omar@example.com' })).status).toBe(401);

        // The refused tries did not make the wait longer.
        advance(15 * MINUTE - 33_000 - 1);
        expectBlocked(await signIn(app, SARA.password), 1);
        advance(1);
        expect((await signIn(app, SARA.password)).status).toBe(registered ? 200 : 401);
      }, manyIps);
    }
    const [withAccount, without] = answers;
    expect(withAccount).toEqual(without);
    expect(withAccount?.map((one) => (one as unknown[])[0])).toEqual([
      ...Array<number>(30).fill(401),
      ...Array<number>(3).fill(429),
    ]);
  });

  it('a known device keeps working while the account is blocked for new ones', async () => {
    await inWorld(async (world) => {
      const { app } = world;
      const cookie = await knownBrowser(world);
      for (let n = 0; n < 30; n += 1) await signIn(app, WRONG);
      expectBlocked(await signIn(app, SARA.password), 15 * 60);

      const res = await signIn(app, SARA.password, { cookie });
      expect([res.status, res.body]).toMatchObject([200, { status: 'signed_in' }]);
      // Its owner may also mistype.
      expect((await signIn(app, WRONG, { cookie })).status).toBe(401);
      expect((await signIn(app, SARA.password, { cookie })).status).toBe(200);

      // It is known for Sara only: for another email it is like any browser.
      const omar = { email: 'omar@example.com', cookie };
      for (let n = 0; n < 30; n += 1) await signIn(app, WRONG, { email: omar.email });
      expectBlocked(await signIn(app, WRONG, omar), 15 * 60);
    }, manyIps);
  });

  it('30 in 15 minutes on a known device, which leave new devices alone', async () => {
    await inWorld(async (world) => {
      const { app, advance } = world;
      const cookie = await knownBrowser(world);
      for (let n = 0; n < 30; n += 1) {
        expect((await signIn(app, WRONG, { cookie })).status).toBe(401);
      }
      expectBlocked(await signIn(app, SARA.password, { cookie }), 15 * 60);
      expect((await signIn(app, SARA.password)).body).toMatchObject({ status: 'code_required' });
      advance(15 * MINUTE);
      expect((await signIn(app, SARA.password, { cookie })).status).toBe(200);
    }, manyIps);
  });

  it('a correct password gives its place back', async () => {
    const two = { max: 2, windowMs: HOUR };
    await inWorld(
      async (world) => {
        const { app } = world;
        const known = await knownBrowser(world);
        for (const cookie of ['', known]) {
          expect((await signIn(app, WRONG, { cookie })).status).toBe(401);
          for (let n = 0; n < 4; n += 1) {
            expect((await signIn(app, SARA.password, { cookie })).status).toBe(200);
          }
          expect((await signIn(app, WRONG, { cookie })).status).toBe(401);
          expectBlocked(await signIn(app, SARA.password, { cookie }), 60 * 60);
        }
      },
      { ...manyIps, limits: { wrongPasswordsPerEmail: two, wrongPasswordsPerKnownDevice: two } },
    );
  });

  it('gives the place back when the correct password ends in another error', async () => {
    await inWorld(
      async (world) => {
        const { app, breakMail } = world;
        await knownBrowser(world);
        breakMail(true);
        for (let n = 0; n < 3; n += 1) {
          expect((await signIn(app, SARA.password)).status).toBe(503);
        }
      },
      { ...manyIps, limits: { wrongPasswordsPerEmail: { max: 1, windowMs: HOUR } } },
    );
  });

  it('guesses at the same time cannot pass a limit together', async () => {
    const two = { max: 2, windowMs: HOUR };
    const expected = [401, 401, 429, 429, 429, 429];
    const together = (guess: () => PromiseLike<Response>) =>
      Promise.all(Array.from({ length: 6 }, guess));

    await inWorld(
      async (world) => {
        const { app } = world;
        const cookie = await knownBrowser(world);
        // On a new device, on a known one, and for an email without an account.
        const nobody = { email: 'nobody@example.com' };
        for (const options of [{}, { cookie }, nobody]) {
          expect(statusesOf(await together(() => signIn(app, WRONG, options)))).toEqual(expected);
        }
      },
      { ...manyIps, limits: { wrongPasswordsPerEmail: two, wrongPasswordsPerKnownDevice: two } },
    );
    await inWorld(
      async ({ app }) => {
        const ip = newIp();
        expect(statusesOf(await together(() => signIn(app, WRONG, { ip })))).toEqual(expected);
      },
      { ...manyIps, limits: { wrongPasswordsPerIp: two } },
    );
  });

  describe('new-device emails', () => {
    const signInResend = '/api/auth/sign-in/resend';

    it('5 per hour, sign-ins and resends together', async () => {
      await inWorld(async (world) => {
        const { app, sent, advance } = world;
        const known = await knownBrowser(world);
        sent.length = 0;
        let cookie = '';
        for (let n = 0; n < 4; n += 1) {
          const res = await signIn(app, SARA.password);
          expect(res.status).toBe(200);
          cookie = cookieFrom(res);
          advance(MINUTE);
        }
        expect((await post(app, signInResend, cookie)).status).toBe(200);
        const code = codeIn(sent.at(-1));
        // Within the 60 seconds nothing is sent, so there is nothing to refuse.
        expect((await signIn(app, SARA.password)).status).toBe(200);
        advance(MINUTE);
        const attempts = await database.db.$count(signInAttempts);

        expectBlocked(await signIn(app, SARA.password), 55 * 60);
        expectBlocked(await post(app, signInResend, cookie), 55 * 60);
        expect(sent).toHaveLength(5);
        expect(await database.db.$count(signInAttempts)).toBe(attempts);
        // Somebody without the password sees nothing of it.
        expect((await signIn(app, WRONG)).status).toBe(401);
        // The last code, and a device that needs none, still work.
        expect((await signIn(app, SARA.password, { cookie: known })).status).toBe(200);
        expect((await post(app, `${SIGN_IN}/verify`, cookie, { code })).status).toBe(200);

        advance(55 * MINUTE);
        expect((await signIn(app, SARA.password)).status).toBe(200);
      }, manyIps);
    });

    it('10 per day', async () => {
      await inWorld(async (world) => {
        const { app, advance } = world;
        await knownBrowser(world);
        for (let n = 0; n < 10; n += 1) {
          if (n === 5) advance(HOUR);
          expect((await signIn(app, SARA.password)).status).toBe(200);
          advance(MINUTE);
        }
        // 70 minutes after the first one.
        expectBlocked(await signIn(app, SARA.password), 24 * 60 * 60 - 70 * 60);
      }, manyIps);
    });

    it('a stranger’s sign-ups do not use them up, and they do not use up sign-ups', async () => {
      await inWorld(async (world) => {
        const { app, advance } = world;
        await knownBrowser(world);
        // The sign-up of the account was the first of the five.
        for (let n = 0; n < 4; n += 1) expect((await signUp(app, SARA.email)).status).toBe(200);
        expect((await signUp(app, SARA.email)).status).toBe(429);
        for (let n = 0; n < 5; n += 1) {
          expect((await signIn(app, SARA.password)).status).toBe(200);
          advance(MINUTE);
        }
        expect((await signIn(app, SARA.password)).status).toBe(429);
        // 60 minutes after the sign-ups, but only 55 after the last new-device email.
        advance(55 * MINUTE - 1);
        expect((await signUp(app, SARA.email)).status).toBe(429);
        advance(1);
        expect((await signUp(app, SARA.email)).status).toBe(200);
      }, manyIps);
    });
  });

  it('resends and failed codes per IP are shared with sign-up', async () => {
    const two = { max: 2, windowMs: HOUR };
    await inWorld(
      async (world) => {
        const { app, sent } = world;
        await knownBrowser(world);
        const ours = cookieFrom(await signIn(app, SARA.password));
        const code = codeIn(sent.at(-1));
        const theirs = cookieFrom(await signUp(app, 'omar@example.com'));
        const theirCode = codeIn(sent.at(-1));

        const resendOurs = () => post(app, `${SIGN_IN}/resend`, ours);
        expect((await resendOurs()).body).toMatchObject({ error: { code: 'RESEND_TOO_SOON' } });
        expect((await post(app, RESEND, theirs)).body).toMatchObject({
          error: { code: 'RESEND_TOO_SOON' },
        });
        expect((await resendOurs()).body).toMatchObject({ error: { code: 'TOO_MANY_ATTEMPTS' } });
        expect((await post(app, RESEND, theirs)).body).toMatchObject({
          error: { code: 'TOO_MANY_ATTEMPTS' },
        });

        const verifyOurs = (value: string) => post(app, `${SIGN_IN}/verify`, ours, { code: value });
        expect((await verifyOurs(wrong(code))).status).toBe(400);
        expect((await post(app, VERIFY, theirs, { code: wrong(theirCode) })).status).toBe(400);
        const before = await database.db.$count(sessions);
        expect((await verifyOurs(code)).status).toBe(429);
        expect((await post(app, VERIFY, theirs, { code: theirCode })).status).toBe(429);
        expect(await database.db.$count(sessions)).toBe(before);
      },
      { limits: { resendsPerIp: two, failedCodeChecksPerIp: two } },
    );
  });
});

describe('TRUST_PROXY_HOPS', () => {
  const limits = { signUpsPerIp: { max: 2, windowMs: HOUR } };

  async function statuses(app: Express, forwarded: string[]): Promise<number[]> {
    const seen: number[] = [];
    for (const [n, value] of forwarded.entries()) {
      const email = `person${String(n)}@example.com`;
      seen.push((await signUp(app, email, { 'X-Forwarded-For': value })).status);
    }
    return seen;
  }

  it('0: a fake X-Forwarded-For does not avoid the limit', async () => {
    await inWorld(
      async ({ app }) => {
        const fake = ['203.0.113.1', '203.0.113.2', '203.0.113.3', '1.1.1.1, 203.0.113.4'];
        expect(await statuses(app, fake)).toEqual([200, 200, 429, 429]);
      },
      { limits },
    );
  });

  it('1: only the address that our proxy added counts, not what the visitor wrote', async () => {
    await inWorld(
      async ({ app }) => {
        // The proxy adds the real address at the end.
        const fake = ['1.1.1.1, 203.0.113.9', '2.2.2.2, 203.0.113.9', '3.3.3.3, 203.0.113.9'];
        expect(await statuses(app, fake)).toEqual([200, 200, 429]);
        expect(await statuses(app, ['203.0.113.10'])).toEqual([200]);
      },
      { limits, trustProxyHops: 1 },
    );
  });

  it('counts one IPv6 network as one visitor, because a home has very many addresses', async () => {
    await inWorld(
      async ({ app }) => {
        const home = ['2001:db8:1:1::1', '2001:db8:1:1::2', '2001:db8:1:1:abcd::3'];
        expect(await statuses(app, home)).toEqual([200, 200, 429]);
      },
      { limits, trustProxyHops: 1 },
    );
  });
});
